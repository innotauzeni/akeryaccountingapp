package com.telaccount.accounting.pos;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.*;

/** The shop's offers, loyalty cards, gift vouchers and retail settings, and what the till asks before it takes money. */
@RestController
@RequestMapping("/api/pos")
@Transactional
class PosRetailController {
    record SettingRequest(boolean loyaltyEnabled, @NotNull @PositiveOrZero @Digits(integer = 5, fraction = 4) BigDecimal earnRate,
                          @NotNull @Positive @Digits(integer = 5, fraction = 4) BigDecimal pointValue, @NotNull @PositiveOrZero BigDecimal minRedeem,
                          @Pattern(regexp = "|2[0-9]") String scalePrefix) {
    }

    record PromotionRequest(@NotBlank @Size(max = 80) String name, @NotBlank @Pattern(regexp = "PERCENT|AMOUNT|MULTIBUY|BUY_GET") String kind,
                            @PositiveOrZero BigDecimal value, @Positive @Max(1000) Integer buyQty, @Positive @Max(1000) Integer getQty,
                            Long productId, Long categoryId, @Size(max = 30) String couponCode, LocalDate startsOn, LocalDate endsOn,
                            LocalTime fromTime, LocalTime toTime, @Pattern(regexp = "[1-7]{0,7}") String weekdays, Boolean active) {
    }

    record MemberRequest(Long customerId, @Size(max = 150) String name, @Size(max = 40) String phone, @NotBlank @Size(max = 30) String cardNo) {
    }

    record VoucherRequest(@NotNull Long tillId, @NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal amount,
                          @NotBlank @Size(max = 60) String method, @Size(max = 60) String reference, LocalDate expiresOn) {
    }

    record QuoteItem(@NotNull Long productId, @NotNull @Positive BigDecimal quantity, @NotNull @PositiveOrZero BigDecimal unitPrice) {
    }

    record QuoteRequest(@Size(min = 3, max = 3) String currencyCode, @NotNull @Size(max = 200) List<@Valid @NotNull QuoteItem> items, @Size(max = 30) String couponCode) {
    }

    private final JdbcClient jdbc;
    private final PosRetail retail;
    private final JournalService journals;
    private final LogService logs;

    PosRetailController(JdbcClient jdbc, PosRetail retail, JournalService journals, LogService logs) {
        this.jdbc = jdbc;
        this.retail = retail;
        this.journals = journals;
        this.logs = logs;
    }

    // ---- what the till asks

    /** The discounts today's offers give on this cart. */
    @PostMapping("/quote")
    @PreAuthorize("hasAuthority('POS.SALE.CREATE')")
    List<Map<String, Object>> quote(@Valid @RequestBody QuoteRequest r) {
        String base = baseCurrency();
        String currency = r.currencyCode() == null ? base : r.currencyCode();
        BigDecimal rate = currency.equals(base) ? BigDecimal.ONE : rate(currency);
        var offers = retail.offers(r.items().stream().map(i -> new PosRetail.Priced(i.productId(), i.quantity(), i.unitPrice())).toList(), rate, 2, r.couponCode());
        List<Map<String, Object>> out = new ArrayList<>();
        offers.forEach((line, offer) -> out.add(Map.of("productId", r.items().get(line).productId(), "name", offer.name(), "saved", offer.saved(), "discountPercent", offer.discountPercent())));
        return out;
    }

    /** A customer's card and credit, for the paying panel. */
    @GetMapping("/customers/{id}")
    @PreAuthorize("hasAuthority('POS.SALE.CREATE')")
    Map<String, Object> customer(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        Map<String, Object> party = jdbc.sql("select name, coalesce(credit_limit, 0) creditLimit from party where id = ? and company_id = ? and tenant_id = ? and kind = 'CUSTOMER'")
                .params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        Map<String, Object> out = new LinkedHashMap<>(party);
        out.put("owing", owing(id));
        PosRetail.Setting s = retail.setting();
        out.put("points", null);
        if (s.loyaltyEnabled()) {
            jdbc.sql("select points, card_no from pos_loyalty_member where company_id = ? and party_id = ?").params(c.companyId(), id).query().listOfRows().stream().findFirst().ifPresent(m -> {
                out.put("points", m.get("points"));
                out.put("cardNo", m.get("card_no"));
                out.put("pointsWorth", ((BigDecimal) m.get("points")).multiply(s.pointValue()).setScale(2, RoundingMode.DOWN));
                out.put("canRedeem", ((BigDecimal) m.get("points")).compareTo(s.minRedeem()) >= 0);
            });
        }
        return out;
    }

    /** A scanned loyalty card finds its customer. */
    @GetMapping("/loyalty/card/{card}")
    @PreAuthorize("hasAuthority('POS.SALE.CREATE')")
    Map<String, Object> card(@PathVariable String card) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select party_id customerId from pos_loyalty_member where company_id = ? and tenant_id = ? and card_no = ?")
                .params(c.companyId(), c.tenantId(), card.trim()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    @GetMapping("/vouchers/{code}")
    @PreAuthorize("hasAuthority('POS.SALE.CREATE')")
    Map<String, Object> voucher(@PathVariable String code) {
        return retail.voucher(code);
    }

    /** Sells a gift voucher: the money goes to the drawer or the method, and is owed until the voucher is used. */
    @PostMapping("/vouchers")
    @PreAuthorize("hasAuthority('POS.SALE.CREATE')")
    Map<String, Object> sellVoucher(@Valid @RequestBody VoucherRequest r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> till = jdbc.sql("select t.name, t.cash_account_id account, s.id shift from pos_till t join pos_shift s on s.till_id = t.id and s.status = 'OPEN' "
                        + "where t.id = ? and t.tenant_id = ? and t.company_id = ? and t.branch_id = ?")
                .params(r.tillId(), c.tenantId(), c.companyId(), c.branchId()).query().listOfRows().stream().findFirst().orElseThrow(() -> ApiException.bad("Open the till first"));
        boolean cash = r.method().equals("Cash");
        long into = cash ? ((Number) till.get("account")).longValue() : jdbc.sql(
                        "select account_id from payment_method where company_id = ? and tenant_id = ? and name = ? and active and account_id is not null")
                .params(c.companyId(), c.tenantId(), r.method()).query(Long.class).optional().orElseThrow(() -> ApiException.bad("Unknown payment method: " + r.method()));
        if (!cash && jdbc.sql("select count(*) from payment_method where company_id = ? and name = ? and needs_reference").params(c.companyId(), r.method()).query(Long.class).single() > 0
                && (r.reference() == null || r.reference().isBlank())) {
            throw ApiException.bad("Type the " + r.method() + " slip or transaction reference");
        }
        String base = baseCurrency(), text = "Gift voucher sold at " + till.get("name");
        BigDecimal amount = r.amount(), zero = BigDecimal.ZERO;
        long liability = retail.voucherLiability();
        long journal = journals.postSystem("CASH", c.branchId(), LocalDate.now(), base, BigDecimal.ONE, text, r.reference() == null ? "Voucher" : r.reference(), List.of(
                new SystemLine(into, text, amount, zero, amount, zero),
                new SystemLine(liability, text, zero, amount, zero, amount))).getId();
        LocalDate expires = r.expiresOn() == null ? LocalDate.now().plusYears(1) : r.expiresOn();
        Map<String, Object> voucher = retail.newVoucher(amount, base, expires, journal);
        if (cash) {
            jdbc.sql("insert into pos_cash_movement (tenant_id, shift_id, currency_code, kind, amount, account_id, reason, journal_id, created_by, created_at) values (?, ?, ?, 'VOUCHER', ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(c.tenantId(), till.get("shift"), base, amount, liability, "Voucher " + voucher.get("code"), journal, c.actor()).update();
        }
        logs.audit("CREATE", "GiftVoucher", voucher.get("code"), null, Map.of("amount", amount, "method", r.method()));
        Map<String, Object> out = new LinkedHashMap<>(voucher);
        out.put("expiresOn", expires.toString());
        return out;
    }

    @GetMapping("/vouchers")
    @PreAuthorize("hasAuthority('POS.VOUCHER.VIEW')")
    PageResult<Map<String, Object>> vouchers(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows = jdbc.sql("""
                        select id, code, currency_code currency, initial_amount amount, balance, cast(expires_on as char) expiresOn, issued_by issuedBy,
                          cast(issued_at as char) issuedAt from pos_voucher where company_id = ? and tenant_id = ? order by id desc limit 2000""")
                .params(c.companyId(), c.tenantId()).query().listOfRows();
        return Listing.inMemory(rows, params, r -> r.get("code") + " " + r.get("issuedBy"));
    }

    // ---- loyalty

    @GetMapping("/loyalty")
    @PreAuthorize("hasAuthority('POS.LOYALTY.VIEW')")
    PageResult<Map<String, Object>> members(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows = jdbc.sql("""
                        select m.id, m.card_no cardNo, p.name, p.phone, m.points, cast(m.joined_at as char) joinedAt
                        from pos_loyalty_member m join party p on p.id = m.party_id where m.company_id = ? and m.tenant_id = ? order by p.name""")
                .params(c.companyId(), c.tenantId()).query().listOfRows();
        return Listing.inMemory(rows, params, r -> r.get("name") + " " + r.get("cardNo") + " " + r.get("phone"));
    }

    /** An existing customer, or a new one made from a name and phone, gets a card. */
    @PostMapping("/loyalty")
    @PreAuthorize("hasAuthority('POS.LOYALTY.CREATE')")
    Map<String, Object> join(@Valid @RequestBody MemberRequest r) {
        RequestContext c = RequestContext.get();
        Long party = r.customerId();
        if (party == null) {
            if (r.name() == null || r.name().isBlank()) {
                throw ApiException.bad("Choose a customer, or type the new customer's name");
            }
            String name = r.name().trim();
            if (jdbc.sql("select count(*) from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and name = ? and not is_deleted").params(c.companyId(), c.tenantId(), name).query(Long.class).single() > 0) {
                throw ApiException.bad("A customer with that name exists. Choose them from the list");
            }
            jdbc.sql("insert into party (tenant_id, company_id, kind, code, name, phone, payment_terms_days, active, uuid, created_at, created_by, is_deleted) values (?, ?, 'CUSTOMER', ?, ?, ?, 0, 1, uuid(), utc_timestamp(6), ?, 0)")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), "LOY-" + r.cardNo().trim(), name, r.phone(), c.actor())).update();
            party = jdbc.sql("select id from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and name = ? and not is_deleted").params(c.companyId(), c.tenantId(), name).query(Long.class).single();
        } else if (jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'CUSTOMER'").params(party, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown customer");
        }
        try {
            jdbc.sql("insert into pos_loyalty_member (tenant_id, company_id, party_id, card_no, joined_at) values (?, ?, ?, ?, utc_timestamp(6))")
                    .params(c.tenantId(), c.companyId(), party, r.cardNo().trim()).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That customer already has a card, or that card number is taken");
        }
        return Map.of("customerId", party);
    }

    @GetMapping("/loyalty/options")
    @PreAuthorize("hasAuthority('POS.LOYALTY.VIEW')")
    Map<String, Object> loyaltyOptions() {
        RequestContext c = RequestContext.get();
        return Map.of("customers", jdbc.sql("select id, name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted order by name limit 2000")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    // ---- promotions

    @GetMapping("/promotions")
    @PreAuthorize("hasAuthority('POS.PROMO.VIEW')")
    PageResult<Map<String, Object>> promotions(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows = jdbc.sql("""
                        select p.id, p.name, p.kind, p.value, p.buy_qty buyQty, p.get_qty getQty, p.product_id productId, p.category_id categoryId, p.coupon_code couponCode,
                          cast(p.starts_on as char) startsOn, cast(p.ends_on as char) endsOn, date_format(p.from_time, '%H:%i') fromTime, date_format(p.to_time, '%H:%i') toTime,
                          p.weekdays, p.active, coalesce(r.name, g.name, 'Everything') appliesTo
                        from pos_promotion p left join product r on r.id = p.product_id left join product_category g on g.id = p.category_id
                        where p.company_id = ? and p.tenant_id = ? order by p.active desc, p.name""").params(c.companyId(), c.tenantId()).query().listOfRows();
        return Listing.inMemory(rows, params, r -> r.get("name") + " " + r.get("couponCode") + " " + r.get("appliesTo"));
    }

    @GetMapping("/promotions/options")
    @PreAuthorize("hasAuthority('POS.PROMO.VIEW')")
    Map<String, Object> promotionOptions() {
        RequestContext c = RequestContext.get();
        return Map.of("products", jdbc.sql("select id, name from product where company_id = ? and tenant_id = ? and active and not is_deleted order by name limit 3000").params(c.companyId(), c.tenantId()).query().listOfRows(),
                "categories", jdbc.sql("select id, name from product_category where company_id = ? and tenant_id = ? order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @PostMapping("/promotions")
    @PreAuthorize("hasAuthority('POS.PROMO.CREATE')")
    void addPromotion(@Valid @RequestBody PromotionRequest r) {
        savePromotion(null, r);
    }

    @PutMapping("/promotions/{id}")
    @PreAuthorize("hasAuthority('POS.PROMO.EDIT')")
    void editPromotion(@PathVariable long id, @Valid @RequestBody PromotionRequest r) {
        savePromotion(id, r);
    }

    private void savePromotion(Long id, PromotionRequest r) {
        RequestContext c = RequestContext.get();
        if (r.kind().equals("PERCENT") && (r.value() == null || r.value().signum() <= 0 || r.value().compareTo(BigDecimal.valueOf(100)) > 0)) {
            throw ApiException.bad("A percentage off is between 0 and 100");
        }
        if ((r.kind().equals("AMOUNT") || r.kind().equals("MULTIBUY")) && (r.value() == null || r.value().signum() <= 0)) {
            throw ApiException.bad(r.kind().equals("AMOUNT") ? "Say how much comes off each item" : "Say the price of the bundle");
        }
        if (r.kind().equals("MULTIBUY") && r.buyQty() == null || r.kind().equals("BUY_GET") && (r.buyQty() == null || r.getQty() == null)) {
            throw ApiException.bad("Say how many must be bought" + (r.kind().equals("BUY_GET") ? " and how many are free" : ""));
        }
        if (r.productId() != null && jdbc.sql("select count(*) from product where id = ? and company_id = ?").params(r.productId(), c.companyId()).query(Long.class).single() == 0
                || r.categoryId() != null && jdbc.sql("select count(*) from product_category where id = ? and company_id = ?").params(r.categoryId(), c.companyId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown product or category");
        }
        String coupon = r.couponCode() == null || r.couponCode().isBlank() ? null : r.couponCode().trim().toUpperCase();
        List<Object> values = new ArrayList<>(Arrays.asList(r.name().trim(), r.kind(), r.value(), r.buyQty(), r.getQty(), r.productId(), r.categoryId(), coupon,
                r.startsOn(), r.endsOn(), r.fromTime(), r.toTime(), r.weekdays() == null || r.weekdays().isBlank() ? null : r.weekdays(), !Boolean.FALSE.equals(r.active())));
        if (id == null) {
            values.add(c.tenantId());
            values.add(c.companyId());
            jdbc.sql("insert into pos_promotion (name, kind, value, buy_qty, get_qty, product_id, category_id, coupon_code, starts_on, ends_on, from_time, to_time, weekdays, active, tenant_id, company_id) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                    .params(values).update();
        } else {
            values.add(id);
            values.add(c.companyId());
            if (jdbc.sql("update pos_promotion set name = ?, kind = ?, value = ?, buy_qty = ?, get_qty = ?, product_id = ?, category_id = ?, coupon_code = ?, starts_on = ?, ends_on = ?, from_time = ?, to_time = ?, weekdays = ?, active = ? where id = ? and company_id = ?")
                    .params(values).update() == 0) {
                throw ApiException.notFound();
            }
        }
        logs.audit("SAVE", "Promotion", r.name(), null, r);
    }

    // ---- settings

    @GetMapping("/retail")
    @PreAuthorize("hasAuthority('POS.RETAIL.VIEW')")
    PosRetail.Setting settings() {
        return retail.setting();
    }

    @PutMapping("/retail")
    @PreAuthorize("hasAuthority('POS.RETAIL.EDIT')")
    void saveSettings(@Valid @RequestBody SettingRequest r) {
        RequestContext c = RequestContext.get();
        jdbc.sql("""
                        insert into pos_retail_setting (company_id, tenant_id, loyalty_enabled, earn_rate, point_value, min_redeem, scale_prefix) values (?, ?, ?, ?, ?, ?, ?)
                        on duplicate key update loyalty_enabled = values(loyalty_enabled), earn_rate = values(earn_rate), point_value = values(point_value),
                          min_redeem = values(min_redeem), scale_prefix = values(scale_prefix)""")
                .params(Arrays.asList(c.companyId(), c.tenantId(), r.loyaltyEnabled(), r.earnRate(), r.pointValue(), r.minRedeem(),
                        r.scalePrefix() == null || r.scalePrefix().isBlank() ? null : r.scalePrefix())).update();
        logs.audit("SAVE", "RetailSettings", c.companyId(), null, r);
    }

    // ---- helpers

    private BigDecimal owing(long customer) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select coalesce(sum(case when document_type = 'SALES_CREDIT' then -(total - settled) else total - settled end * exchange_rate), 0) from trade_document "
                        + "where company_id = ? and tenant_id = ? and party_id = ? and status = 'POSTED' and not is_deleted and document_type in ('SALES_INVOICE', 'SALES_DEBIT', 'SALES_CREDIT')")
                .params(c.companyId(), c.tenantId(), customer).query(BigDecimal.class).single().setScale(2, RoundingMode.HALF_UP);
    }

    private String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single();
    }

    private BigDecimal rate(String currency) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select rate from exchange_rate where company_id = ? and tenant_id = ? and currency_code = ? and rate_date <= ? order by rate_date desc limit 1")
                .params(c.companyId(), c.tenantId(), currency, LocalDate.now()).query(BigDecimal.class).optional()
                .orElseThrow(() -> ApiException.bad("Enter an exchange rate for " + currency + " first"));
    }
}
