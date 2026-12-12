package com.telaccount.accounting.wallet;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.sms.SmsService;
import com.telaccount.accounting.storage.StorageService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.core.io.InputStreamResource;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.ContentDisposition;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.*;

/**
 * An organisation's wallet. It pays the system owner by bank transfer or mobile money, uploads the proof and a reference that has never been used,
 * and waits for the owner to load the amount. Cash is handed to the owner, who records it. The wallet buys SMS and email credits.
 */
@RestController
@RequestMapping("/api/wallet")
@Transactional
class WalletController {
    /** How each way of paying matches a receiving account of the owner's. */
    static final Map<String, String> METHODS = new LinkedHashMap<>();

    static {
        METHODS.put("BANK_TRANSFER", "BANK");
        METHODS.put("ECOCASH", "ECOCASH");
        METHODS.put("ONEMONEY", "ONEMONEY");
        METHODS.put("INNBUCKS", "INNBUCKS");
        METHODS.put("TELECASH", "TELECASH");
        METHODS.put("OMARI", "OMARI");
        METHODS.put("OTHER_WALLET", "OTHER");
    }

    record Buy(@NotBlank @Pattern(regexp = "SMS|EMAIL") String kind, @Positive @Max(1_000_000) long credits) {
    }

    private final JdbcClient jdbc;
    private final WalletService wallet;
    private final StorageService storage;
    private final SmsService sms;
    private final LogService logs;

    WalletController(JdbcClient jdbc, WalletService wallet, StorageService storage, SmsService sms, LogService logs) {
        this.jdbc = jdbc;
        this.wallet = wallet;
        this.storage = storage;
        this.sms = sms;
        this.logs = logs;
    }

    static BigDecimal option(JdbcClient jdbc, String key) {
        String v = jdbc.sql("select option_value from platform_option where option_key = ?").param(key).query(String.class).optional().orElse(null);
        try {
            return v == null || v.isBlank() ? null : new BigDecimal(v.trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private BigDecimal smsPrice(long tenantId) {
        BigDecimal own = jdbc.sql("select price_per_sms from tenant_sms where tenant_id = ?").param(tenantId).query(BigDecimal.class).list().stream().filter(Objects::nonNull).findFirst().orElse(null);
        return own != null && own.signum() > 0 ? own : option(jdbc, "sms.defaultPrice");
    }

    @GetMapping
    @PreAuthorize("hasAuthority('COM.WALLET.VIEW')")
    Map<String, Object> overview() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("balance", wallet.balance(c.tenantId()));
        out.put("currency", "USD");
        out.put("accounts", jdbc.sql("""
                select id, kind, name, bank_name bankName, account_name accountName, account_number accountNumber, branch, currency, instructions
                from payment_account where active order by sort_order, id""").query().listOfRows());
        out.put("methods", METHODS);
        out.put("topups", jdbc.sql("""
                select t.id, t.method, t.amount, t.currency, cast(t.paid_on as char) paidOn, t.reference, t.statement_reference statementReference, t.status, t.credited,
                       t.decision_note decisionNote, cast(t.created_at as char) createdAt, cast(t.decided_at as char) decidedAt, a.name accountName,
                       (select f.id from stored_file f where f.entity_type = 'WALLET_TOPUP' and f.entity_id = t.id and f.deleted_at is null order by f.id desc limit 1) proofId
                from wallet_topup t left join payment_account a on a.id = t.payment_account_id where t.tenant_id = ? order by t.id desc limit 50""")
                .param(c.tenantId()).query().listOfRows());
        out.put("transactions", jdbc.sql("""
                select id, kind, amount, balance_after balanceAfter, description, cast(created_at as char) `at` from wallet_txn where tenant_id = ? order by id desc limit 50""")
                .param(c.tenantId()).query().listOfRows());
        var credits = jdbc.sql("select (select coalesce(max(balance), 0) from tenant_sms where tenant_id = :t) sms, (select coalesce(max(balance), 0) from tenant_email where tenant_id = :t) email, "
                        + "(select coalesce(max(enabled), 0) from tenant_sms where tenant_id = :t) smsOn, (select coalesce(max(enabled), 0) from tenant_email where tenant_id = :t) emailOn")
                .param("t", c.tenantId()).query().listOfRows().getFirst();
        out.put("credits", credits);
        Map<String, Object> prices = new LinkedHashMap<>();
        prices.put("sms", smsPrice(c.tenantId()));
        prices.put("email", option(jdbc, "email.defaultPrice"));
        out.put("prices", prices);
        return out;
    }

    @PostMapping(value = "/topups", consumes = "multipart/form-data")
    @PreAuthorize("hasAuthority('COM.WALLET.CREATE')")
    Map<String, Object> request(@RequestParam String method, @RequestParam BigDecimal amount, @RequestParam(defaultValue = "USD") String currency,
                                @RequestParam Long paymentAccountId, @RequestParam String reference, @RequestParam(required = false) String statementReference,
                                @RequestParam(required = false) String payerName, @RequestParam(required = false) String payerAccount,
                                @RequestParam(required = false) LocalDate paidOn, @RequestParam(required = false) String note,
                                @RequestParam MultipartFile proof) throws IOException {
        RequestContext c = RequestContext.get();
        String kind = METHODS.get(method);
        if (kind == null) {
            throw ApiException.bad("Choose how you paid: bank transfer or mobile money. Cash is handed to your provider, who records it");
        }
        if (amount == null || amount.signum() <= 0 || amount.compareTo(new BigDecimal("1000000")) > 0 || amount.scale() > 2 && amount.stripTrailingZeros().scale() > 2) {
            throw ApiException.bad("Enter the amount you paid, with at most two decimals");
        }
        if (!currency.matches("USD|ZWG")) {
            throw ApiException.bad("Currency must be USD or ZWG");
        }
        var account = jdbc.sql("select kind, currency, active from payment_account where id = ?").param(paymentAccountId).query().listOfRows();
        if (account.isEmpty() || !Boolean.TRUE.equals(truth(account.getFirst().get("active"))) || !kind.equals(account.getFirst().get("kind"))) {
            throw ApiException.bad("Choose the account you paid into, from the list shown");
        }
        if (!currency.equals(account.getFirst().get("currency"))) {
            throw ApiException.bad("That account takes " + account.getFirst().get("currency") + ". Choose an account in the currency you paid");
        }
        String ref = reference == null ? "" : reference.trim();
        String refKey = WalletService.key(ref);
        if (refKey.length() < 4 || ref.length() > 80) {
            throw ApiException.bad("Enter the reference from your bank or phone: at least 4 letters or numbers");
        }
        String stmt = statementReference == null || statementReference.isBlank() ? null : statementReference.trim();
        String stmtKey = stmt == null ? null : WalletService.key(stmt);
        if (stmt != null && (stmtKey.length() < 3 || stmt.length() > 80)) {
            throw ApiException.bad("The statement reference is too short");
        }
        if (paidOn != null && (paidOn.isAfter(LocalDate.now()) || paidOn.isBefore(LocalDate.now().minusDays(90)))) {
            throw ApiException.bad("The date you paid must be within the last 90 days, and not in the future");
        }
        if (proof == null || proof.isEmpty()) {
            throw ApiException.bad("Attach the proof of payment: a picture of the slip or a screenshot of the message");
        }
        if (jdbc.sql("select count(*) from wallet_topup where tenant_id = ? and status = 'PENDING'").param(c.tenantId()).query(Long.class).single() >= 5) {
            throw ApiException.bad("You already have 5 payments waiting to be checked. Wait for them to be loaded first");
        }
        long id;
        try {
            var holder = new org.springframework.jdbc.support.GeneratedKeyHolder();
            jdbc.sql("""
                            insert into wallet_topup (tenant_id, method, payment_account_id, amount, currency, paid_on, reference, ref_key, statement_reference, statement_key,
                              payer_name, payer_account, note, status, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, utc_timestamp(6))""")
                    .params(Arrays.asList(c.tenantId(), method, paymentAccountId, amount.setScale(2, RoundingMode.HALF_UP), currency, paidOn, ref, refKey, stmt, stmtKey,
                            blank(payerName), blank(payerAccount), blank(note), c.actor())).update(holder);
            id = holder.getKey().longValue();
        } catch (DuplicateKeyException e) {
            String msg = String.valueOf(e.getMessage());
            throw ApiException.bad(msg.contains("uq_topup_statement") ? "That statement reference was already used for this account" : "That reference was already used. Each payment has its own reference");
        }
        storage.save(proof.getOriginalFilename(), proof.getBytes(), "WALLET_PROOF", "WALLET_TOPUP", id);
        logs.audit("REQUEST", "WalletTopup", id, null, Map.of("method", method, "amount", amount, "currency", currency));
        return Map.of("id", id, "status", "PENDING");
    }

    @PostMapping("/topups/{id}/cancel")
    @PreAuthorize("hasAuthority('COM.WALLET.CREATE')")
    void cancel(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        // the reference is released so a payment entered wrongly can be entered again
        if (jdbc.sql("update wallet_topup set status = 'CANCELLED', ref_key = concat(ref_key, '#C', id), statement_key = if(statement_key is null, null, concat(statement_key, '#C', id)), decided_at = utc_timestamp(6), decided_by = ? where id = ? and tenant_id = ? and status = 'PENDING'")
                .params(c.actor(), id, c.tenantId()).update() == 0) {
            throw ApiException.bad("Only a payment that is still waiting can be withdrawn");
        }
        logs.audit("CANCEL", "WalletTopup", id, null, null);
    }

    @GetMapping("/topups/{id}/proof")
    @PreAuthorize("hasAuthority('COM.WALLET.VIEW')")
    ResponseEntity<InputStreamResource> proof(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        Long fileId = jdbc.sql("select f.id from stored_file f join wallet_topup t on t.id = f.entity_id where f.entity_type = 'WALLET_TOPUP' and t.id = ? and t.tenant_id = ? and f.tenant_id = ? and f.deleted_at is null order by f.id desc limit 1")
                .params(id, c.tenantId(), c.tenantId()).query(Long.class).optional().orElseThrow(ApiException::notFound);
        StorageService.Download d = storage.openAny(fileId);
        return ResponseEntity.ok().header("Content-Type", d.contentType()).header("Content-Length", String.valueOf(d.size()))
                .header("Content-Disposition", ContentDisposition.attachment().filename(d.fileName(), StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff").body(new InputStreamResource(d.content()));
    }

    /** Spends wallet money on SMS or email credits at the owner's price. */
    @PostMapping("/buy-credits")
    @PreAuthorize("hasAuthority('COM.WALLET.CREATE')")
    Map<String, Object> buy(@Valid @RequestBody Buy r) {
        RequestContext c = RequestContext.get();
        boolean isSms = r.kind().equals("SMS");
        BigDecimal price = isSms ? smsPrice(c.tenantId()) : option(jdbc, "email.defaultPrice");
        if (price == null || price.signum() <= 0) {
            throw ApiException.bad("Your provider has not set a price for " + (isSms ? "SMS" : "email") + " credits yet");
        }
        if (jdbc.sql("select count(*) from " + (isSms ? "tenant_sms" : "tenant_email") + " where tenant_id = ? and enabled").param(c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad((isSms ? "SMS" : "Bulk email") + " is not switched on for your organisation. Ask your provider to switch it on");
        }
        BigDecimal cost = price.multiply(BigDecimal.valueOf(r.credits())).setScale(2, RoundingMode.HALF_UP);
        BigDecimal after = wallet.change(c.tenantId(), "SPEND", cost.negate(), r.credits() + " " + (isSms ? "SMS" : "email") + " credits at " + price.stripTrailingZeros().toPlainString(), isSms ? "SMS" : "EMAIL", null, c.actor());
        if (isSms) {
            jdbc.sql("update tenant_sms set balance = balance + ? where tenant_id = ?").params(r.credits(), c.tenantId()).update();
            sms.ledger(c.tenantId(), r.credits(), cost, "USD", "Bought with wallet money", c.actor());
        } else {
            jdbc.sql("update tenant_email set balance = balance + ? where tenant_id = ?").params(r.credits(), c.tenantId()).update();
            jdbc.sql("insert into email_credit (tenant_id, change_amount, price, currency, note, created_by, created_at) values (?, ?, ?, 'USD', 'Bought with wallet money', ?, utc_timestamp(6))")
                    .params(c.tenantId(), r.credits(), cost, c.actor()).update();
        }
        logs.audit("BUY", "WalletCredits", r.kind(), null, Map.of("credits", r.credits(), "cost", cost));
        return Map.of("cost", cost, "balance", after);
    }

    static Boolean truth(Object v) {
        return v instanceof Boolean b ? b : v instanceof Number n && n.intValue() != 0;
    }

    static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
