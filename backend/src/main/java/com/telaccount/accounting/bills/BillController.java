package com.telaccount.accounting.bills;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.setup.SystemAccounts;
import com.telaccount.accounting.sms.SmsService;
import com.telaccount.accounting.trade.application.PostingService;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.security.crypto.keygen.KeyGenerators;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.time.LocalDate;
import java.util.*;

/**
 * Selling bills and tokens over the counter: ZESA, airtime, DStv, Nyaradzo and the rest. Each sale is paid for from a prepaid float held with the
 * vending provider; the customer pays the amount and any fee into a bank or cash account. The provider is called outside any database
 * transaction and the sale is written down before and after, so that a failure part-way never loses track of money.
 */
@RestController
@RequestMapping("/api/bills")
class BillController {
    record Settings(boolean enabled, @Size(max = 300) String baseUrl, @Size(max = 150) String username, @Size(max = 200) String password, boolean demoMode, @Size(max = 60) String demoVendorNumber,
                    @Size(max = 60) String liveVendorNumber, @Size(max = 60) String terminalId, @Size(max = 60) String aggregator, @Size(max = 30) String sourceMobile, boolean smsToken) {
    }

    record Service(@NotBlank @Size(max = 30) String code, @NotBlank @Size(max = 100) String name, @NotBlank @Size(max = 60) String merchant, @NotBlank @Size(max = 80) String product,
                   @Size(max = 60) String accountLabel, boolean needsValidation, boolean isAirtime, boolean needsProduct, @Size(max = 60) String vendorNumber, @PositiveOrZero @Max(100) BigDecimal commissionPct,
                   @PositiveOrZero BigDecimal feeFixed, @PositiveOrZero @Max(100) BigDecimal feePct, @PositiveOrZero BigDecimal minAmount, @PositiveOrZero BigDecimal maxAmount, @Size(max = 10) String colour,
                   Boolean active) {
    }

    record Check(@NotBlank String service, @NotBlank @Size(max = 80) String account) {
    }

    record Sale(@NotBlank String service, @NotBlank @Size(max = 80) String account, @NotNull @Positive @Digits(integer = 10, fraction = 2) BigDecimal amount, @Size(max = 80) String productName,
                @Size(max = 150) String customerName, @Size(max = 30) String customerPhone, @NotNull Long paidToAccountId) {
    }

    record TopUp(@NotNull LocalDate date, @NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal amount, @NotNull Long paidFromAccountId, @Size(max = 100) String reference) {
    }

    record Resolve(@NotBlank @Pattern(regexp = "SUCCESS|FAILED") String outcome, @Size(max = 500) String note, @Size(max = 1000) String token) {
    }

    private final JdbcClient jdbc;
    private final BillGateway gateway;
    private final JournalService journals;
    private final PostingService posting;
    private final SystemAccounts accounts;
    private final EntityManager entities;
    private final SmsService sms;
    private final LogService logs;
    private final TransactionTemplate tx;
    private final String secretKey;
    private final boolean allowPrivate;

    BillController(JdbcClient jdbc, BillGateway gateway, JournalService journals, PostingService posting, SystemAccounts accounts, EntityManager entities, SmsService sms, LogService logs,
                   PlatformTransactionManager manager, @Value("${app.secret-key}") String secretKey, @Value("${app.webhooks.allow-private-hosts:false}") boolean allowPrivate) {
        this.jdbc = jdbc;
        this.gateway = gateway;
        this.journals = journals;
        this.posting = posting;
        this.accounts = accounts;
        this.entities = entities;
        this.sms = sms;
        this.logs = logs;
        this.tx = new TransactionTemplate(manager);
        this.secretKey = secretKey;
        this.allowPrivate = allowPrivate;
    }

    // ---- what the sell screen needs

    @GetMapping("/options")
    @PreAuthorize("hasAuthority('BIL.VEND.VIEW')")
    Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        seed();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("services", jdbc.sql("""
                        select code, name, account_label accountLabel, needs_validation needsValidation, is_airtime airtime, needs_product needsProduct, fee_fixed feeFixed, fee_pct feePct,
                          min_amount minAmount, max_amount maxAmount, colour from bill_service where company_id = ? and tenant_id = ? and active order by sort_order, name""")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("accounts", jdbc.sql("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active and (code like '11%' or code like '10%') order by code")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
        Map<String, Object> s = setting();
        out.put("configured", ready(s));
        out.put("demo", s != null && flag(s.get("demo_mode")));
        out.put("floatBalance", floatBalance());
        out.put("currency", baseCurrency());
        return out;
    }

    @PostMapping("/validate")
    @PreAuthorize("hasAuthority('BIL.VEND.CREATE')")
    Map<String, Object> validate(@Valid @RequestBody Check r) {
        Map<String, Object> s = connectionRow();
        Map<String, Object> service = service(r.service());
        BillGateway.Reply reply = gateway.validate(connection(s), def(service), r.account().trim(), BillGateway.reference("V", "chk"), vendorNumber(s, service));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("success", reply.success());
        out.put("customerName", reply.customerName());
        out.put("arrears", reply.arrears());
        out.put("narrative", reply.narrative());
        return out;
    }

    // ---- selling

    @PostMapping("/sell")
    @PreAuthorize("hasAuthority('BIL.VEND.CREATE')")
    Map<String, Object> sell(@Valid @RequestBody Sale r) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        Map<String, Object> s = connectionRow();
        Map<String, Object> service = service(r.service());
        moneyAccount(r.paidToAccountId());
        BigDecimal amount = r.amount().setScale(2, RoundingMode.HALF_UP);
        BigDecimal min = (BigDecimal) service.get("min_amount"), max = (BigDecimal) service.get("max_amount");
        if (min.signum() > 0 && amount.compareTo(min) < 0 || max.signum() > 0 && amount.compareTo(max) > 0) {
            throw ApiException.bad("For " + service.get("name") + " the amount must be " + (min.signum() > 0 ? "at least " + min.toPlainString() : "") + (min.signum() > 0 && max.signum() > 0 ? " and " : "") + (max.signum() > 0 ? "at most " + max.toPlainString() : ""));
        }
        if (Boolean.TRUE.equals(flag(service.get("needs_product"))) && (r.productName() == null || r.productName().isBlank())) {
            throw ApiException.bad("Give the product name from your provider for " + service.get("name"));
        }
        BigDecimal fee = ((BigDecimal) service.get("fee_fixed")).add(amount.multiply((BigDecimal) service.get("fee_pct")).movePointLeft(2)).setScale(2, RoundingMode.HALF_UP);
        BigDecimal commission = amount.multiply((BigDecimal) service.get("commission_pct")).movePointLeft(2).setScale(2, RoundingMode.HALF_UP);
        BigDecimal floatCost = amount.subtract(commission);
        BigDecimal balance = floatBalance();
        if (balance.compareTo(floatCost) < 0) {
            throw ApiException.bad("The float with the provider is " + balance.toPlainString() + ", which is not enough for this sale. Top it up first");
        }
        String account = r.account().trim();
        long id = insertPending(c, branch, service, account, amount, fee, commission, floatCost, r);
        String number = "BIL" + String.format("%07d", id);
        jdbc.sql("update bill_txn set number = ? where id = ?").params(number, id).update();

        // the provider is asked outside any database transaction: whatever happens next, the sale is already on record
        BillGateway.Reply reply = gateway.vend(connection(s), def(service), account, amount, baseCurrency(), r.productName(), BillGateway.reference("S", number), vendorNumber(s, service));
        boolean unknown = !reply.success() && "68".equals(reply.code());
        String status = reply.success() ? "SUCCESS" : unknown ? "UNKNOWN" : "FAILED";
        String narrative = unknown ? "No answer from the provider. Do not sell again until you have checked with them whether it went through" : reply.narrative();
        jdbc.sql("""
                        update bill_txn set status = ?, response_code = ?, narrative = ?, vendor_reference = ?, transaction_reference = ?, token = ?, voucher = ?, units = ?, arrears = ?, receipt_number = ?,
                          initial_balance = ?, final_balance = ?, customer_name = coalesce(customer_name, ?), raw_response = ? where id = ?""")
                .params(Arrays.asList(status, reply.code(), cut(narrative, 500), reply.vendorReference(), reply.transactionReference(), cut(reply.token(), 1000), cut(reply.voucher(), 200), reply.units(), cut(reply.arrears(), 100),
                        reply.receiptNumber(), reply.initialBalance(), reply.finalBalance(), cut(reply.customerName(), 150), reply.raw(), id)).update();
        if (reply.success()) {
            post(id);
            tell(id);
        }
        logs.audit("SELL", "BillTxn", number, null, Map.of("service", service.get("code"), "amount", amount, "status", status));
        return receipt(id);
    }

    private long insertPending(RequestContext c, long branch, Map<String, Object> service, String account, BigDecimal amount, BigDecimal fee, BigDecimal commission, BigDecimal floatCost, Sale r) {
        var key = new org.springframework.jdbc.support.GeneratedKeyHolder();
        jdbc.sql("""
                        insert into bill_txn (tenant_id, company_id, branch_id, service_code, service_name, merchant, product, account, amount, fee, commission, float_cost, currency, status,
                          customer_name, customer_phone, paid_to_account_id, performed_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, service.get("code"), service.get("name"), service.get("merchant"), r.productName() == null || r.productName().isBlank() ? service.get("product") : r.productName(),
                        account, amount, fee, commission, floatCost, baseCurrency(), blank(r.customerName()), blank(r.customerPhone()), r.paidToAccountId(), c.actor())).update(key);
        return key.getKey().longValue();
    }

    /** The money side of a sale that went through: what the customer paid in, less what leaves the float, and the rest is the company's. */
    private void post(long id) {
        Map<String, Object> t = row(id);
        BigDecimal amount = (BigDecimal) t.get("amount"), fee = (BigDecimal) t.get("fee"), floatCost = (BigDecimal) t.get("float_cost");
        BigDecimal paid = amount.add(fee), income = paid.subtract(floatCost), none = BigDecimal.ZERO;
        String text = cut(t.get("service_name") + " " + t.get("account") + ", " + t.get("number"), 250);
        try {
            tx.executeWithoutResult(status -> {
                accounts.ensureFor("BIL_FLOAT");
                accounts.ensureFor("BIL_INCOME");
                List<SystemLine> lines = new ArrayList<>();
                lines.add(new SystemLine(((Number) t.get("paid_to_account_id")).longValue(), text, paid, none, paid, none));
                if (floatCost.signum() > 0) {
                    lines.add(new SystemLine(posting.account("BIL_FLOAT"), text, none, floatCost, none, floatCost));
                }
                if (income.signum() > 0) {
                    lines.add(new SystemLine(posting.account("BIL_INCOME"), text, none, income, none, income));
                }
                long journal = journals.postSystem("CASH", ((Number) t.get("branch_id")).longValue(), LocalDate.now(), (String) t.get("currency"), BigDecimal.ONE, text, (String) t.get("number"), lines).getId();
                entities.flush();
                jdbc.sql("update bill_txn set journal_id = ?, posting_note = null where id = ?").params(journal, id).update();
            });
        } catch (RuntimeException e) {
            // the provider has been paid from the float: never hide that, and let the user finish the entry
            jdbc.sql("update bill_txn set posting_note = ? where id = ?").params(cut("Sold, but not yet in the books: " + e.getMessage(), 300), id).update();
        }
    }

    private void tell(long id) {
        Map<String, Object> t = row(id);
        Map<String, Object> s = setting();
        String phone = (String) t.get("customer_phone");
        if (s == null || !flag(s.get("sms_token")) || phone == null || phone.isBlank()) {
            return;
        }
        String body;
        if (t.get("token") != null) {
            String first = ((String) t.get("token")).split("#")[0].split("\\|")[0];
            String units = t.get("units") == null ? "" : " (" + t.get("units") + " kWh)";
            String more = ((String) t.get("token")).contains("#") ? " [more tokens: see receipt]" : "";
            body = t.get("service_name") + " token: " + first + units + more + ". Meter " + t.get("account") + ". Ref " + t.get("number") + ". Thank you.";
        } else if (t.get("voucher") != null) {
            body = t.get("service_name") + " voucher: " + t.get("voucher") + ". " + t.get("currency") + " " + t.get("amount") + ". Ref " + t.get("number") + ".";
        } else {
            body = t.get("service_name") + " paid: " + t.get("currency") + " " + t.get("amount") + " for " + t.get("account") + ". Ref " + t.get("number") + ". Thank you.";
        }
        sms.later(phone, body, "BILL", "BillTxn", id, "bill-" + id);
    }

    // ---- what has been sold

    @GetMapping("/transactions")
    @PreAuthorize("hasAuthority('BIL.TXN.VIEW')")
    PageResult<Map<String, Object>> transactions(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows = jdbc.sql("""
                        select id, number, cast(created_at as char) createdAt, service_code serviceCode, service_name service, account, amount, fee, status, narrative, customer_name customerName, customer_phone customerPhone,
                          performed_by performedBy, journal_id is not null posted, posting_note postingNote from bill_txn where company_id = ? and tenant_id = ? order by id desc limit 2000""")
                .params(c.companyId(), c.tenantId()).query().listOfRows();
        String service = params.get("serviceCode"), status = params.get("status");
        rows = rows.stream().filter(r -> (service == null || service.isBlank() || service.equals(r.get("serviceCode"))) && (status == null || status.isBlank() || status.equals(r.get("status")))).toList();
        return Listing.inMemory(rows, params, r -> r.get("number") + " " + r.get("service") + " " + r.get("account") + " " + r.get("customerName") + " " + r.get("customerPhone"));
    }

    @GetMapping("/transactions/{id}")
    @PreAuthorize("hasAuthority('BIL.TXN.VIEW')")
    Map<String, Object> receipt(@PathVariable long id) {
        Map<String, Object> t = row(id);
        Map<String, Object> out = new LinkedHashMap<>();
        for (String k : List.of("id", "number", "service_name", "account", "amount", "fee", "currency", "status", "narrative", "token", "voucher", "units", "arrears", "receipt_number", "initial_balance", "final_balance",
                "customer_name", "customer_phone", "performed_by", "posting_note", "vendor_reference", "transaction_reference")) {
            out.put(camel(k), t.get(k));
        }
        out.put("createdAt", String.valueOf(t.get("created_at")));
        out.put("posted", t.get("journal_id") != null);
        return out;
    }

    /** A sale that got no answer: once the provider has said whether it went through, the user records it here. */
    @PostMapping("/transactions/{id}/resolve")
    @PreAuthorize("hasAuthority('BIL.TXN.EDIT')")
    Map<String, Object> resolve(@PathVariable long id, @Valid @RequestBody Resolve r) {
        Map<String, Object> t = row(id);
        if (!"UNKNOWN".equals(t.get("status"))) {
            throw ApiException.bad("Only a sale with no answer can be settled by hand");
        }
        jdbc.sql("update bill_txn set status = ?, narrative = ?, token = coalesce(?, token) where id = ?")
                .params(r.outcome(), cut("Settled by hand by " + RequestContext.get().actor() + (r.note() == null || r.note().isBlank() ? "" : ": " + r.note().trim()), 500), blank(r.token()), id).update();
        if (r.outcome().equals("SUCCESS")) {
            post(id);
            tell(id);
        }
        logs.audit("RESOLVE", "BillTxn", id, null, r);
        return receipt(id);
    }

    @PostMapping("/transactions/{id}/sms")
    @PreAuthorize("hasAuthority('BIL.TXN.EDIT')")
    void resend(@PathVariable long id) {
        Map<String, Object> t = row(id);
        if (!"SUCCESS".equals(t.get("status")) || t.get("customer_phone") == null) {
            throw ApiException.bad("Only a sale that went through, with the customer's phone number, can be sent");
        }
        sms.later((String) t.get("customer_phone"), (t.get("token") != null ? t.get("service_name") + " token: " + ((String) t.get("token")).split("#")[0].split("\\|")[0] : t.get("voucher") != null ? t.get("service_name") + " voucher: " + t.get("voucher") : t.get("service_name") + " paid")
                + ". Ref " + t.get("number") + ".", "BILL", "BillTxn", id, "bill-" + id + "-" + System.currentTimeMillis());
    }

    // ---- the float held with the provider

    @GetMapping("/float")
    @PreAuthorize("hasAuthority('BIL.FLOAT.VIEW')")
    Map<String, Object> floatView() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("balance", floatBalance());
        out.put("toppedUp", jdbc.sql("select coalesce(sum(amount), 0) from bill_float where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(BigDecimal.class).single());
        out.put("used", jdbc.sql("select coalesce(sum(float_cost), 0) from bill_txn where company_id = ? and tenant_id = ? and status in ('SUCCESS', 'UNKNOWN')").params(c.companyId(), c.tenantId()).query(BigDecimal.class).single());
        out.put("earned", jdbc.sql("select coalesce(sum(amount + fee - float_cost), 0) from bill_txn where company_id = ? and tenant_id = ? and status = 'SUCCESS'").params(c.companyId(), c.tenantId()).query(BigDecimal.class).single());
        out.put("topUps", jdbc.sql("select f.id, cast(f.topup_date as char) topUpDate, f.amount, f.reference, a.name account, f.created_by createdBy from bill_float f join account a on a.id = f.paid_from_account_id where f.company_id = ? and f.tenant_id = ? order by f.id desc limit 200")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("accounts", jdbc.sql("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active and (code like '11%' or code like '10%') order by code")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
        return out;
    }

    /** Money sent to the provider to sell from. It moves from the bank to the float. */
    @PostMapping("/float")
    @PreAuthorize("hasAuthority('BIL.FLOAT.CREATE')")
    Map<String, Object> topUp(@Valid @RequestBody TopUp r) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        moneyAccount(r.paidFromAccountId());
        var key = new org.springframework.jdbc.support.GeneratedKeyHolder();
        jdbc.sql("insert into bill_float (tenant_id, company_id, branch_id, topup_date, amount, paid_from_account_id, reference, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, r.date(), r.amount(), r.paidFromAccountId(), blank(r.reference()), c.actor())).update(key);
        long id = key.getKey().longValue();
        BigDecimal none = BigDecimal.ZERO;
        tx.executeWithoutResult(status -> {
            accounts.ensureFor("BIL_FLOAT");
            String text = "Bill payments float top-up" + (blank(r.reference()) == null ? "" : ", " + r.reference().trim());
            long journal = journals.postSystem("CASH", branch, r.date(), baseCurrency(), BigDecimal.ONE, text, "FLOAT" + id, List.of(
                    new SystemLine(posting.account("BIL_FLOAT"), text, r.amount(), none, r.amount(), none), new SystemLine(r.paidFromAccountId(), text, none, r.amount(), none, r.amount()))).getId();
            entities.flush();
            jdbc.sql("update bill_float set journal_id = ? where id = ?").params(journal, id).update();
        });
        logs.audit("FLOAT", "BillFloat", id, null, r);
        return Map.of("balance", floatBalance());
    }

    // ---- the provider's connection and the company's own list of services

    @GetMapping("/settings")
    @PreAuthorize("hasAuthority('BIL.SETUP.VIEW')")
    Map<String, Object> getSettings() {
        Map<String, Object> s = setting();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("enabled", s != null && flag(s.get("enabled")));
        out.put("baseUrl", s == null ? "" : s.get("base_url"));
        out.put("username", s == null ? "" : s.get("username"));
        out.put("hasPassword", s != null && s.get("password_cipher") != null);
        out.put("demoMode", s == null || flag(s.get("demo_mode")));
        out.put("demoVendorNumber", s == null ? "" : s.get("demo_vendor_number"));
        out.put("liveVendorNumber", s == null ? "" : s.get("live_vendor_number"));
        out.put("terminalId", s == null ? "" : s.get("terminal_id"));
        out.put("aggregator", s == null ? "" : s.get("aggregator"));
        out.put("sourceMobile", s == null ? "" : s.get("source_mobile"));
        out.put("smsToken", s == null || flag(s.get("sms_token")));
        return out;
    }

    /** An empty password keeps the one saved. The password is stored encrypted and is never sent back. */
    @PutMapping("/settings")
    @PreAuthorize("hasAuthority('BIL.SETUP.EDIT')")
    void saveSettings(@Valid @RequestBody Settings r) {
        RequestContext c = RequestContext.get();
        if (r.baseUrl() != null && !r.baseUrl().isBlank()) {
            requireAllowed(r.baseUrl().trim());
        }
        String cipher = null;
        if (r.password() != null && !r.password().isBlank()) {
            if (secretKey.length() < 24) {
                throw ApiException.bad("The server has no APP_SECRET_KEY, so the password cannot be stored");
            }
            String salt = KeyGenerators.string().generateKey();
            cipher = salt + ":" + Encryptors.delux(secretKey, salt).encrypt(r.password());
        }
        jdbc.sql("""
                        insert into bill_setting (company_id, tenant_id, enabled, base_url, username, password_cipher, demo_mode, demo_vendor_number, live_vendor_number, terminal_id, aggregator, source_mobile, sms_token, updated_by, updated_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))
                        on duplicate key update enabled = values(enabled), base_url = values(base_url), username = values(username), password_cipher = coalesce(values(password_cipher), password_cipher),
                          demo_mode = values(demo_mode), demo_vendor_number = values(demo_vendor_number), live_vendor_number = values(live_vendor_number), terminal_id = values(terminal_id),
                          aggregator = values(aggregator), source_mobile = values(source_mobile), sms_token = values(sms_token), updated_by = values(updated_by), updated_at = values(updated_at)""")
                .params(Arrays.asList(c.companyId(), c.tenantId(), r.enabled(), blank(r.baseUrl()), blank(r.username()), cipher, r.demoMode(), blank(r.demoVendorNumber()), blank(r.liveVendorNumber()), blank(r.terminalId()),
                        blank(r.aggregator()), blank(r.sourceMobile()), r.smsToken(), c.actor())).update();
        logs.audit("UPDATE", "BillSetting", c.companyId(), null, Map.of("enabled", r.enabled(), "demo", r.demoMode()));
    }

    /** Asks the provider for a product list: it answers only to a correct user name and password. */
    @PostMapping("/settings/test")
    @PreAuthorize("hasAuthority('BIL.SETUP.EDIT')")
    Map<String, Object> test() {
        Map<String, Object> s = connectionRow();
        Map<String, Object> reply = gateway.products(connection(s), "ZETDC");
        int status = ((Number) reply.get("status")).intValue();
        return Map.of("ok", status >= 200 && status < 300, "status", status, "message", status == 401 || status == 403 ? "The provider refused the user name or password" : status == 0 ? String.valueOf(reply.get("body")) : status >= 200 && status < 300 ? "Connected" : "The provider answered " + status);
    }

    @GetMapping("/services")
    @PreAuthorize("hasAuthority('BIL.SERVICE.VIEW')")
    PageResult<Map<String, Object>> services(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        seed();
        return Listing.inMemory(jdbc.sql("""
                        select id, code, name, merchant, product, account_label accountLabel, needs_validation needsValidation, is_airtime isAirtime, needs_product needsProduct, vendor_number vendorNumber,
                          commission_pct commissionPct, fee_fixed feeFixed, fee_pct feePct, min_amount minAmount, max_amount maxAmount, colour, active from bill_service where company_id = ? and tenant_id = ? order by sort_order, name""")
                .params(c.companyId(), c.tenantId()).query().listOfRows(), params, r -> r.get("code") + " " + r.get("name") + " " + r.get("merchant"));
    }

    @PostMapping("/services")
    @PreAuthorize("hasAuthority('BIL.SERVICE.CREATE')")
    void addService(@Valid @RequestBody Service r) {
        RequestContext c = RequestContext.get();
        try {
            jdbc.sql("""
                            insert into bill_service (tenant_id, company_id, code, name, merchant, product, account_label, needs_validation, is_airtime, needs_product, vendor_number, commission_pct, fee_fixed, fee_pct,
                              min_amount, max_amount, colour, sort_order, active) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), r.code().trim().toUpperCase(), r.name().trim(), r.merchant().trim().toUpperCase(), r.product().trim(), label(r.accountLabel()), r.needsValidation(), r.isAirtime(), r.needsProduct(),
                            blank(r.vendorNumber()), zero(r.commissionPct()), zero(r.feeFixed()), zero(r.feePct()), zero(r.minAmount()), zero(r.maxAmount()), blank(r.colour()), 500, !Boolean.FALSE.equals(r.active()))).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a service with that code");
        }
    }

    @PutMapping("/services/{id}")
    @PreAuthorize("hasAuthority('BIL.SERVICE.EDIT')")
    void editService(@PathVariable long id, @Valid @RequestBody Service r) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("""
                        update bill_service set name = ?, merchant = ?, product = ?, account_label = ?, needs_validation = ?, is_airtime = ?, needs_product = ?, vendor_number = ?, commission_pct = ?, fee_fixed = ?, fee_pct = ?,
                          min_amount = ?, max_amount = ?, colour = ?, active = ? where id = ? and company_id = ? and tenant_id = ?""")
                .params(Arrays.asList(r.name().trim(), r.merchant().trim().toUpperCase(), r.product().trim(), label(r.accountLabel()), r.needsValidation(), r.isAirtime(), r.needsProduct(), blank(r.vendorNumber()), zero(r.commissionPct()),
                        zero(r.feeFixed()), zero(r.feePct()), zero(r.minAmount()), zero(r.maxAmount()), blank(r.colour()), !Boolean.FALSE.equals(r.active()), id, c.companyId(), c.tenantId())).update() == 0) {
            throw ApiException.notFound();
        }
    }

    // ---- helpers

    private void seed() {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from bill_service where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(Long.class).single() > 0) {
            return;
        }
        int order = 10;
        for (BillCatalog.Def d : BillCatalog.DEFAULTS) {
            jdbc.sql("""
                            insert ignore into bill_service (tenant_id, company_id, code, name, merchant, product, account_label, needs_validation, is_airtime, needs_product, colour, sort_order, active)
                            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
                    .params(c.tenantId(), c.companyId(), d.code(), d.name(), d.merchant(), d.product(), d.accountLabel(), d.validate(), d.airtime(), d.needsProduct(), d.colour(), order, !d.needsProduct()).update();
            order += 10;
        }
    }

    private Map<String, Object> setting() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select * from bill_setting where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElse(null);
    }

    private static boolean ready(Map<String, Object> s) {
        return s != null && flag(s.get("enabled")) && s.get("base_url") != null && s.get("username") != null && s.get("password_cipher") != null;
    }

    private Map<String, Object> connectionRow() {
        Map<String, Object> s = setting();
        if (!ready(s)) {
            throw ApiException.bad("Bill payments are not set up yet. Enter the provider's address, user name and password under Provider Settings, and switch it on");
        }
        requireAllowed(((String) s.get("base_url")).trim());
        return s;
    }

    private BillGateway.Connection connection(Map<String, Object> s) {
        String[] parts = ((String) s.get("password_cipher")).split(":", 2);
        String password = Encryptors.delux(secretKey, parts[0]).decrypt(parts[1]);
        return new BillGateway.Connection((String) s.get("base_url"), (String) s.get("username"), password, flag(s.get("demo_mode")), (String) s.get("demo_vendor_number"), (String) s.get("live_vendor_number"),
                (String) s.get("terminal_id"), (String) s.get("aggregator"), (String) s.get("source_mobile"));
    }

    private String vendorNumber(Map<String, Object> s, Map<String, Object> service) {
        String v = (String) service.get("vendor_number");
        if (v == null || v.isBlank()) {
            v = (String) (flag(s.get("demo_mode")) ? s.get("demo_vendor_number") : s.get("live_vendor_number"));
        }
        if (v == null || v.isBlank()) {
            throw ApiException.bad("Enter the vendor number under Provider Settings");
        }
        return v.trim();
    }

    private Map<String, Object> service(String code) {
        RequestContext c = RequestContext.get();
        seed();
        return jdbc.sql("select * from bill_service where company_id = ? and tenant_id = ? and code = ? and active").params(c.companyId(), c.tenantId(), code).query().listOfRows().stream().findFirst()
                .orElseThrow(() -> ApiException.bad("That service is not on offer"));
    }

    private static BillCatalog.Def def(Map<String, Object> s) {
        return new BillCatalog.Def((String) s.get("code"), (String) s.get("name"), (String) s.get("merchant"), (String) s.get("product"), (String) s.get("account_label"), flag(s.get("needs_validation")), flag(s.get("is_airtime")),
                flag(s.get("needs_product")), (String) s.get("colour"));
    }

    private Map<String, Object> row(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select * from bill_txn where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private BigDecimal floatBalance() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select (select coalesce(sum(amount), 0) from bill_float where company_id = :c and tenant_id = :t) - (select coalesce(sum(float_cost), 0) from bill_txn where company_id = :c and tenant_id = :t and status in ('SUCCESS', 'UNKNOWN'))")
                .param("c", c.companyId()).param("t", c.tenantId()).query(BigDecimal.class).single();
    }

    private long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        return branch;
    }

    private void moneyAccount(long account) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from account where id = ? and company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active").params(account, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose the bank or cash account");
        }
    }

    private String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single();
    }

    /** Only public https addresses, so a company cannot make the server call machines inside its own network. */
    private void requireAllowed(String url) {
        URI uri;
        try {
            uri = URI.create(url);
        } catch (IllegalArgumentException e) {
            throw ApiException.bad("That is not a valid address");
        }
        if (uri.getHost() == null || uri.getUserInfo() != null || !("https".equals(uri.getScheme()) || allowPrivate && "http".equals(uri.getScheme()))) {
            throw ApiException.bad("The provider's address must start with https://");
        }
        try {
            for (InetAddress a : InetAddress.getAllByName(uri.getHost())) {
                boolean internal = a.isLoopbackAddress() || a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isAnyLocalAddress() || a.isMulticastAddress() || a.getAddress().length == 16 && (a.getAddress()[0] & 0xfe) == 0xfc;
                if (!allowPrivate && internal) {
                    throw ApiException.bad("That address is not allowed");
                }
            }
        } catch (UnknownHostException e) {
            throw ApiException.bad("The provider's address cannot be found");
        }
    }

    private static String camel(String s) {
        StringBuilder out = new StringBuilder();
        boolean up = false;
        for (char ch : s.toCharArray()) {
            if (ch == '_') {
                up = true;
            } else {
                out.append(up ? Character.toUpperCase(ch) : ch);
                up = false;
            }
        }
        return out.toString();
    }

    private static boolean flag(Object v) {
        return v instanceof Boolean b ? b : v instanceof Number n && n.intValue() != 0;
    }

    private static String label(String s) {
        return s == null || s.isBlank() ? "Account number" : s.trim();
    }

    private static BigDecimal zero(BigDecimal v) {
        return v == null ? BigDecimal.ZERO : v;
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static String cut(String s, int n) {
        return s == null ? null : s.length() > n ? s.substring(0, n) : s;
    }
}
