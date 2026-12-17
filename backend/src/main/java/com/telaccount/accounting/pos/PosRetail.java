package com.telaccount.accounting.pos;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.setup.SystemAccounts;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.trade.domain.TradeDocument;
import jakarta.persistence.EntityManager;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.security.SecureRandom;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.*;

/**
 * What a shop needs on top of selling: promotions and coupons, loyalty points, gift vouchers and selling on account.
 * Points and vouchers are money the shop owes until used, so they sit in liability accounts: earning points is a cost,
 * using them or a voucher settles the invoice out of that liability.
 */
@Service
class PosRetail {
    record Setting(boolean loyaltyEnabled, BigDecimal earnRate, BigDecimal pointValue, BigDecimal minRedeem, String scalePrefix) {
    }

    /** One line of a cart as promotions see it; price is in the sale's currency. */
    record Priced(long productId, BigDecimal quantity, BigDecimal price) {
    }

    record Offer(long promotionId, String name, BigDecimal saved, BigDecimal discountPercent) {
    }

    private record Promotion(long id, String name, String kind, BigDecimal value, Integer buyQty, Integer getQty, Long productId, Long categoryId,
                             String couponCode, LocalDate startsOn, LocalDate endsOn, LocalTime fromTime, LocalTime toTime, String weekdays) {
    }

    private record Member(long id, BigDecimal points) {
    }

    private static final String LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private final SecureRandom random = new SecureRandom();
    private final JdbcClient jdbc;
    private final JournalService journals;
    private final PostingService posting;
    private final SystemAccounts accounts;
    private final EntityManager entities;

    PosRetail(JdbcClient jdbc, JournalService journals, PostingService posting, SystemAccounts accounts, EntityManager entities) {
        this.jdbc = jdbc;
        this.journals = journals;
        this.posting = posting;
        this.accounts = accounts;
        this.entities = entities;
    }

    Setting setting() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select loyalty_enabled loyaltyEnabled, earn_rate earnRate, point_value pointValue, min_redeem minRedeem, scale_prefix scalePrefix from pos_retail_setting where company_id = ? and tenant_id = ?")
                .params(c.companyId(), c.tenantId()).query(Setting.class).optional()
                .orElse(new Setting(false, BigDecimal.ONE, new BigDecimal("0.01"), BigDecimal.valueOf(100), null));
    }

    // ---- promotions

    /** The best running offer for each line, or nothing. Offers are never added together. */
    Map<Integer, Offer> offers(List<Priced> cart, BigDecimal rate, int scale, String coupon) {
        RequestContext c = RequestContext.get();
        LocalDateTime now = LocalDateTime.now();
        String code = coupon == null ? "" : coupon.trim().toUpperCase();
        List<Promotion> running = jdbc.sql("""
                        select id, name, kind, value, buy_qty buyQty, get_qty getQty, product_id productId, category_id categoryId, coupon_code couponCode,
                          starts_on startsOn, ends_on endsOn, from_time fromTime, to_time toTime, weekdays
                        from pos_promotion where company_id = ? and tenant_id = ? and active""").params(c.companyId(), c.tenantId()).query(Promotion.class).list().stream()
                .filter(p -> p.startsOn() == null || !now.toLocalDate().isBefore(p.startsOn()))
                .filter(p -> p.endsOn() == null || !now.toLocalDate().isAfter(p.endsOn()))
                .filter(p -> p.fromTime() == null || !now.toLocalTime().isBefore(p.fromTime()))
                .filter(p -> p.toTime() == null || !now.toLocalTime().isAfter(p.toTime()))
                .filter(p -> p.weekdays() == null || p.weekdays().isBlank() || p.weekdays().contains(String.valueOf(now.getDayOfWeek().getValue())))
                .filter(p -> p.couponCode() == null || p.couponCode().equalsIgnoreCase(code))
                .toList();
        if (!code.isEmpty() && running.stream().noneMatch(p -> code.equalsIgnoreCase(p.couponCode()))) {
            throw ApiException.bad("Coupon " + code + " is not running");
        }
        Map<Integer, Offer> out = new HashMap<>();
        for (int i = 0; i < cart.size(); i++) {
            Priced line = cart.get(i);
            Long category = jdbc.sql("select category_id from product where id = ? and company_id = ?").params(line.productId(), c.companyId())
                    .query((rs, n) -> (Long) rs.getObject(1, Long.class)).list().stream().filter(Objects::nonNull).findFirst().orElse(null);
            BigDecimal gross = line.quantity().multiply(line.price());
            for (Promotion p : running) {
                if (p.productId() != null && p.productId() != line.productId() || p.categoryId() != null && !p.categoryId().equals(category) || gross.signum() <= 0) {
                    continue;
                }
                BigDecimal saved = saving(p, line, gross, rate, scale).min(gross).setScale(scale, RoundingMode.HALF_UP);
                if (saved.signum() > 0 && (!out.containsKey(i) || saved.compareTo(out.get(i).saved()) > 0)) {
                    out.put(i, new Offer(p.id(), p.name(), saved, saved.multiply(BigDecimal.valueOf(100)).divide(gross, 4, RoundingMode.HALF_UP)));
                }
            }
        }
        return out;
    }

    private static BigDecimal saving(Promotion p, Priced line, BigDecimal gross, BigDecimal rate, int scale) {
        // Amounts on a promotion are in the base currency, like prices.
        BigDecimal value = p.value() == null ? BigDecimal.ZERO : p.kind().equals("PERCENT") ? p.value() : p.value().divide(rate, scale, RoundingMode.HALF_UP);
        return switch (p.kind()) {
            case "PERCENT" -> gross.multiply(value).divide(BigDecimal.valueOf(100), scale, RoundingMode.HALF_UP);
            case "AMOUNT" -> value.min(line.price()).multiply(line.quantity());
            case "MULTIBUY" -> {
                BigDecimal size = BigDecimal.valueOf(p.buyQty() == null ? 0 : p.buyQty());
                if (size.signum() == 0) {
                    yield BigDecimal.ZERO;
                }
                BigDecimal bundles = line.quantity().divide(size, 0, RoundingMode.DOWN);
                yield bundles.multiply(size.multiply(line.price()).subtract(value));
            }
            case "BUY_GET" -> {
                int size = (p.buyQty() == null ? 0 : p.buyQty()) + (p.getQty() == null ? 0 : p.getQty());
                if (p.getQty() == null || size == 0) {
                    yield BigDecimal.ZERO;
                }
                yield line.quantity().divide(BigDecimal.valueOf(size), 0, RoundingMode.DOWN).multiply(BigDecimal.valueOf(p.getQty())).multiply(line.price());
            }
            default -> BigDecimal.ZERO;
        };
    }

    // ---- paying with points or a voucher, earning points

    /** Takes a voucher for part of an invoice. Returns the journal. */
    long useVoucher(long sale, TradeDocument invoice, String code, BigDecimal amount) {
        RequestContext c = RequestContext.get();
        Map<String, Object> v = voucher(code);
        if (v.get("expiresOn") != null && LocalDate.parse((String) v.get("expiresOn")).isBefore(LocalDate.now())) {
            throw ApiException.bad("That voucher expired on " + v.get("expiresOn"));
        }
        if (!v.get("currency").equals(invoice.getCurrencyCode())) {
            throw ApiException.bad("That voucher is in " + v.get("currency"));
        }
        if (amount.compareTo((BigDecimal) v.get("balance")) > 0) {
            throw ApiException.bad("That voucher has only " + ((BigDecimal) v.get("balance")).setScale(2, RoundingMode.HALF_UP) + " left");
        }
        jdbc.sql("update pos_voucher set balance = balance - ? where id = ? and company_id = ?").params(amount, v.get("id"), c.companyId()).update();
        jdbc.sql("insert into pos_voucher_txn (voucher_id, sale_id, amount, at) values (?, ?, ?, utc_timestamp(6))").params(v.get("id"), sale, amount.negate()).update();
        return settle(invoice, "POS_VOUCHERS", amount, "Gift voucher " + v.get("code"));
    }

    Map<String, Object> voucher(String code) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id, code, currency_code currency, balance, initial_amount amount, cast(expires_on as char) expiresOn from pos_voucher where company_id = ? and tenant_id = ? and code = ? for update")
                .params(c.companyId(), c.tenantId(), code == null ? "" : code.trim().toUpperCase()).query().listOfRows().stream().findFirst()
                .orElseThrow(() -> ApiException.bad("There is no voucher with that number"));
    }

    /** A new voucher with its own number; the caller posts the money that paid for it. */
    Map<String, Object> newVoucher(BigDecimal amount, String currency, LocalDate expires, Long journal) {
        RequestContext c = RequestContext.get();
        StringBuilder code = new StringBuilder("GV-");
        for (int i = 0; i < 8; i++) {
            code.append(LETTERS.charAt(random.nextInt(LETTERS.length())));
            if (i == 3) {
                code.append('-');
            }
        }
        jdbc.sql("insert into pos_voucher (tenant_id, company_id, code, currency_code, initial_amount, balance, expires_on, issued_by, issued_at, journal_id) values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6), ?)")
                .params(Arrays.asList(c.tenantId(), c.companyId(), code.toString(), currency, amount, amount, expires, c.actor(), journal)).update();
        return Map.of("code", code.toString(), "amount", amount, "currency", currency);
    }

    long voucherLiability() {
        accounts.ensureFor("POS_VOUCHERS");
        return posting.account("POS_VOUCHERS");
    }

    /** Pays part of an invoice with points: amount is the money they are worth, in the sale's currency. */
    long usePoints(long sale, TradeDocument invoice, long customer, BigDecimal amount) {
        Setting s = setting();
        Member m = member(customer).orElseThrow(() -> ApiException.bad("That customer has no loyalty card"));
        if (!s.loyaltyEnabled()) {
            throw ApiException.bad("Loyalty is switched off");
        }
        BigDecimal points = amount.multiply(invoice.getExchangeRate()).divide(s.pointValue(), 4, RoundingMode.UP);
        if (m.points().compareTo(s.minRedeem()) < 0) {
            throw ApiException.bad("Points can be used from " + s.minRedeem().stripTrailingZeros().toPlainString() + ". This card has " + m.points().setScale(2, RoundingMode.DOWN));
        }
        if (points.compareTo(m.points()) > 0) {
            throw ApiException.bad("This card has only " + m.points().setScale(2, RoundingMode.DOWN) + " points");
        }
        long journal = settle(invoice, "POS_LOYALTY", amount, "Loyalty points used");
        points(m.id(), sale, points.negate(), "USED", journal);
        return journal;
    }

    /** Points for the money actually spent, and what they will cost. */
    BigDecimal earn(long sale, TradeDocument invoice, long customer, BigDecimal paidWithPoints) {
        Setting s = setting();
        Optional<Member> m = s.loyaltyEnabled() ? member(customer) : Optional.empty();
        if (m.isEmpty()) {
            return BigDecimal.ZERO;
        }
        BigDecimal spent = invoice.getTotal().subtract(paidWithPoints).multiply(invoice.getExchangeRate());
        BigDecimal points = spent.multiply(s.earnRate()).setScale(2, RoundingMode.DOWN);
        BigDecimal worth = points.multiply(s.pointValue()).setScale(2, RoundingMode.HALF_UP);
        if (points.signum() <= 0) {
            return BigDecimal.ZERO;
        }
        Long journal = worth.signum() == 0 ? null : post(invoice, "POS_LOYALTY_COST", "POS_LOYALTY", worth, "Loyalty points earned", true);
        points(m.get().id(), sale, points, "EARNED", journal);
        return points;
    }

    /** A void gives everything back: points used, points earned and voucher money. */
    void reverse(long sale, TradeDocument invoice) {
        for (Map<String, Object> t : jdbc.sql("select member_id, points, journal_id from pos_loyalty_txn where sale_id = ?").param(sale).query().listOfRows()) {
            jdbc.sql("update pos_loyalty_member set points = points - ? where id = ?").params(t.get("points"), t.get("member_id")).update();
            // points used were posted by the sale payment, which is reversed with the other payments
            if (((BigDecimal) t.get("points")).signum() > 0 && t.get("journal_id") != null) {
                journals.reverseSystem(((Number) t.get("journal_id")).longValue(), LocalDate.now());
            }
        }
        jdbc.sql("delete from pos_loyalty_txn where sale_id = ?").param(sale).update();
        jdbc.sql("update pos_voucher v join pos_voucher_txn t on t.voucher_id = v.id set v.balance = v.balance - t.amount where t.sale_id = ?").param(sale).update();
        jdbc.sql("delete from pos_voucher_txn where sale_id = ?").param(sale).update();
        for (Map<String, Object> p : jdbc.sql("select journal_id, amount from pos_sale_payment where sale_id = ? and journal_id is not null").param(sale).query().listOfRows()) {
            journals.reverseSystem(((Number) p.get("journal_id")).longValue(), LocalDate.now());
            BigDecimal amount = (BigDecimal) p.get("amount");
            invoice.setSettled(invoice.getSettled().subtract(amount));
            invoice.setBaseSettled(invoice.getSettled().signum() == 0 ? BigDecimal.ZERO : invoice.getBaseSettled().subtract(amount.multiply(invoice.getExchangeRate()).setScale(2, RoundingMode.HALF_UP)));
        }
        entities.flush();
    }

    /** Takes back the points earned on the part of a sale that was returned. */
    void takeBackPoints(long sale, BigDecimal returned, BigDecimal saleTotal) {
        for (Map<String, Object> t : jdbc.sql("select member_id, points from pos_loyalty_txn where sale_id = ? and kind = 'EARNED'").param(sale).query().listOfRows()) {
            BigDecimal back = ((BigDecimal) t.get("points")).multiply(returned).divide(saleTotal, 2, RoundingMode.HALF_UP);
            if (back.signum() > 0) {
                BigDecimal worth = back.multiply(setting().pointValue()).setScale(2, RoundingMode.HALF_UP);
                String base = jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single();
                Long journal = worth.signum() == 0 ? null : journals.postSystem("AR", RequestContext.get().branchId(), LocalDate.now(), base, BigDecimal.ONE, "Loyalty points taken back on a return", "Return", List.of(
                        new SystemLine(posting.account("POS_LOYALTY"), "Loyalty points taken back", worth, BigDecimal.ZERO, worth, BigDecimal.ZERO),
                        new SystemLine(posting.account("POS_LOYALTY_COST"), "Loyalty points taken back", BigDecimal.ZERO, worth, BigDecimal.ZERO, worth))).getId();
                points(((Number) t.get("member_id")).longValue(), sale, back.negate(), "RETURNED", journal);
            }
        }
    }

    private Optional<Member> member(long party) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id, points from pos_loyalty_member where company_id = ? and tenant_id = ? and party_id = ? for update")
                .params(c.companyId(), c.tenantId(), party).query(Member.class).optional();
    }

    private void points(long member, long sale, BigDecimal points, String kind, Long journal) {
        jdbc.sql("update pos_loyalty_member set points = points + ? where id = ?").params(points, member).update();
        jdbc.sql("insert into pos_loyalty_txn (member_id, sale_id, points, kind, journal_id, at) values (?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(member, sale, points, kind, journal)).update();
    }

    /** Marks part of the invoice paid out of a liability rather than by money. */
    private long settle(TradeDocument invoice, String liability, BigDecimal amount, String what) {
        accounts.ensureFor(liability);
        BigDecimal base = amount.multiply(invoice.getExchangeRate()).setScale(2, RoundingMode.HALF_UP);
        String text = what + " on " + invoice.getDocumentNumber();
        long journal = journals.postSystem("AR", invoice.getBranchId(), LocalDate.now(), invoice.getCurrencyCode(), invoice.getExchangeRate(), text, invoice.getDocumentNumber(), List.of(
                new SystemLine(posting.account(liability), text, amount, BigDecimal.ZERO, base, BigDecimal.ZERO),
                new SystemLine(posting.account("AR_CONTROL"), text, BigDecimal.ZERO, amount, BigDecimal.ZERO, base))).getId();
        invoice.setSettled(invoice.getSettled().add(amount));
        invoice.setBaseSettled(invoice.getSettled().compareTo(invoice.getTotal()) == 0 ? invoice.getBaseTotal() : invoice.getBaseSettled().add(base));
        entities.flush();
        return journal;
    }

    private long post(TradeDocument invoice, String debit, String credit, BigDecimal base, String what, boolean inBase) {
        accounts.ensureFor(debit);
        accounts.ensureFor(credit);
        String currency = jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single();
        String text = what + " on " + invoice.getDocumentNumber();
        return journals.postSystem("AR", invoice.getBranchId(), LocalDate.now(), currency, BigDecimal.ONE, text, invoice.getDocumentNumber(), List.of(
                new SystemLine(posting.account(debit), text, base, BigDecimal.ZERO, base, BigDecimal.ZERO),
                new SystemLine(posting.account(credit), text, BigDecimal.ZERO, base, BigDecimal.ZERO, base))).getId();
    }
}
