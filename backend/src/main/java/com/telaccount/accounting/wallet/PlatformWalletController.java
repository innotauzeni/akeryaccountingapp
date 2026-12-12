package com.telaccount.accounting.wallet;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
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

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.*;

/** The system owner: says where organisations pay, checks the proof, loads wallets, records cash, and sets what a credit costs. */
@RestController
@RequestMapping("/api/platform/wallet")
@Transactional
class PlatformWalletController {
    record Account(@NotBlank @Pattern(regexp = "BANK|ECOCASH|ONEMONEY|INNBUCKS|TELECASH|OMARI|OTHER") String kind, @NotBlank @Size(max = 120) String name,
                   @Size(max = 120) String bankName, @Size(max = 160) String accountName, @NotBlank @Size(max = 60) String accountNumber, @Size(max = 80) String branch,
                   @NotBlank @Pattern(regexp = "USD|ZWG") String currency, @Size(max = 500) String instructions, boolean active, @Min(0) @Max(9999) int sortOrder) {
    }

    record Approve(@PositiveOrZero BigDecimal credited, @Size(max = 300) String note) {
    }

    record Reject(@NotBlank @Size(max = 300) String note) {
    }

    record Cash(@NotNull Long tenantId, @NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal amount, @Size(max = 80) String receipt, @Size(max = 300) String note) {
    }

    record Adjust(@NotNull Long tenantId, @NotNull BigDecimal amount, @NotBlank @Size(max = 200) String note) {
    }

    record Prices(@PositiveOrZero BigDecimal sms, @PositiveOrZero BigDecimal email) {
    }

    private final JdbcClient jdbc;
    private final WalletService wallet;
    private final StorageService storage;
    private final LogService logs;

    PlatformWalletController(JdbcClient jdbc, WalletService wallet, StorageService storage, LogService logs) {
        this.jdbc = jdbc;
        this.wallet = wallet;
        this.storage = storage;
        this.logs = logs;
    }

    private static void owner() {
        if (!RequestContext.get().owner()) {
            throw ApiException.forbidden("Only the system owner can do this");
        }
    }

    // ---- where organisations pay

    @GetMapping("/accounts")
    @PreAuthorize("hasAuthority('PLT.WALLET.VIEW')")
    List<Map<String, Object>> accounts() {
        owner();
        return jdbc.sql("select id, kind, name, bank_name bankName, account_name accountName, account_number accountNumber, branch, currency, instructions, active, sort_order sortOrder from payment_account order by sort_order, id")
                .query().listOfRows();
    }

    @PostMapping("/accounts")
    @PreAuthorize("hasAuthority('PLT.WALLET.EDIT')")
    void addAccount(@Valid @RequestBody Account a) {
        owner();
        jdbc.sql("insert into payment_account (kind, name, bank_name, account_name, account_number, branch, currency, instructions, active, sort_order, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(a.kind(), a.name().trim(), WalletController.blank(a.bankName()), WalletController.blank(a.accountName()), a.accountNumber().trim(), WalletController.blank(a.branch()),
                        a.currency(), WalletController.blank(a.instructions()), a.active(), a.sortOrder())).update();
        logs.audit("CREATE", "PaymentAccount", a.name(), null, a);
    }

    @PutMapping("/accounts/{id}")
    @PreAuthorize("hasAuthority('PLT.WALLET.EDIT')")
    void editAccount(@PathVariable long id, @Valid @RequestBody Account a) {
        owner();
        if (jdbc.sql("update payment_account set kind = ?, name = ?, bank_name = ?, account_name = ?, account_number = ?, branch = ?, currency = ?, instructions = ?, active = ?, sort_order = ? where id = ?")
                .params(Arrays.asList(a.kind(), a.name().trim(), WalletController.blank(a.bankName()), WalletController.blank(a.accountName()), a.accountNumber().trim(), WalletController.blank(a.branch()),
                        a.currency(), WalletController.blank(a.instructions()), a.active(), a.sortOrder(), id)).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("SAVE", "PaymentAccount", id, null, a);
    }

    // ---- checking payments

    @GetMapping("/topups")
    @PreAuthorize("hasAuthority('PLT.WALLET.VIEW')")
    List<Map<String, Object>> topups(@RequestParam(defaultValue = "PENDING") String status) {
        owner();
        return jdbc.sql("""
                        select t.id, t.tenant_id tenantId, o.name organisation, t.method, t.amount, t.currency, cast(t.paid_on as char) paidOn, t.reference,
                               t.statement_reference statementReference, t.payer_name payerName, t.payer_account payerAccount, t.note, t.status, t.credited,
                               t.decision_note decisionNote, cast(t.created_at as char) createdAt, cast(t.decided_at as char) decidedAt, t.decided_by decidedBy,
                               a.name accountName, a.account_number accountNumber, a.bank_name bankName,
                               (select f.id from stored_file f where f.entity_type = 'WALLET_TOPUP' and f.entity_id = t.id and f.tenant_id = t.tenant_id and f.deleted_at is null order by f.id desc limit 1) proofId
                        from wallet_topup t join tenant o on o.id = t.tenant_id left join payment_account a on a.id = t.payment_account_id
                        where (? = 'ALL' or t.status = ?) order by t.id desc limit 200""").params(status, status).query().listOfRows();
    }

    @GetMapping("/proofs/{fileId}")
    @PreAuthorize("hasAuthority('PLT.WALLET.VIEW')")
    ResponseEntity<InputStreamResource> proof(@PathVariable long fileId) {
        owner();
        // only files that are proofs of a payment can be opened here
        if (jdbc.sql("select count(*) from stored_file where id = ? and entity_type = 'WALLET_TOPUP' and deleted_at is null").param(fileId).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
        StorageService.Download d = storage.openAny(fileId);
        return ResponseEntity.ok().header("Content-Type", d.contentType()).header("Content-Length", String.valueOf(d.size()))
                .header("Content-Disposition", ContentDisposition.inline().filename(d.fileName(), StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff").body(new InputStreamResource(d.content()));
    }

    @PostMapping("/topups/{id}/approve")
    @PreAuthorize("hasAuthority('PLT.WALLET.EDIT')")
    Map<String, Object> approve(@PathVariable long id, @Valid @RequestBody Approve r) {
        owner();
        var rows = jdbc.sql("select tenant_id, amount, currency, reference from wallet_topup where id = ? and status = 'PENDING'").param(id).query().listOfRows();
        if (rows.isEmpty()) {
            throw ApiException.bad("That payment has already been dealt with");
        }
        var t = rows.getFirst();
        BigDecimal paid = (BigDecimal) t.get("amount");
        boolean usd = "USD".equals(t.get("currency"));
        BigDecimal credit = r.credited() != null ? r.credited() : usd ? paid : null;
        if (credit == null || credit.signum() <= 0) {
            throw ApiException.bad("This was paid in " + t.get("currency") + ". Enter how many US dollars to load to the wallet");
        }
        credit = credit.setScale(2, RoundingMode.HALF_UP);
        // the condition makes sure two clicks load the money once
        if (jdbc.sql("update wallet_topup set status = 'APPROVED', credited = ?, decision_note = ?, decided_by = ?, decided_at = utc_timestamp(6) where id = ? and status = 'PENDING'")
                .params(credit, WalletController.blank(r.note()), RequestContext.get().actor(), id).update() == 0) {
            throw ApiException.bad("That payment has already been dealt with");
        }
        BigDecimal after = wallet.change(((Number) t.get("tenant_id")).longValue(), "TOPUP", credit, "Payment " + t.get("reference") + " (" + paid.toPlainString() + " " + t.get("currency") + ")",
                "TOPUP", id, RequestContext.get().actor());
        logs.audit("APPROVE", "WalletTopup", id, null, Map.of("credited", credit));
        return Map.of("balance", after);
    }

    @PostMapping("/topups/{id}/reject")
    @PreAuthorize("hasAuthority('PLT.WALLET.EDIT')")
    void reject(@PathVariable long id, @Valid @RequestBody Reject r) {
        owner();
        // the reference is released, so the organisation can correct a typing mistake and send it again
        if (jdbc.sql("update wallet_topup set status = 'REJECTED', ref_key = concat(ref_key, '#R', id), statement_key = if(statement_key is null, null, concat(statement_key, '#R', id)), decision_note = ?, decided_by = ?, decided_at = utc_timestamp(6) where id = ? and status = 'PENDING'")
                .params(r.note().trim(), RequestContext.get().actor(), id).update() == 0) {
            throw ApiException.bad("That payment has already been dealt with");
        }
        logs.audit("REJECT", "WalletTopup", id, null, r);
    }

    /** Cash is handed to the owner, who loads it at once. */
    @PostMapping("/cash")
    @PreAuthorize("hasAuthority('PLT.WALLET.EDIT')")
    Map<String, Object> cash(@Valid @RequestBody Cash r) {
        owner();
        if (jdbc.sql("select count(*) from tenant where id = ? and not platform").param(r.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
        String actor = RequestContext.get().actor();
        String ref = r.receipt() == null || r.receipt().isBlank() ? null : r.receipt().trim();
        long id;
        try {
            var holder = new org.springframework.jdbc.support.GeneratedKeyHolder();
            // without a receipt number one is made, so every payment still has a reference that is its own
            String temp = ref != null ? ref : "CASH-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
            jdbc.sql("insert into wallet_topup (tenant_id, method, amount, currency, paid_on, reference, ref_key, note, status, credited, decided_by, decided_at, created_by, created_at) values (?, 'CASH', ?, 'USD', ?, ?, ?, ?, 'APPROVED', ?, ?, utc_timestamp(6), ?, utc_timestamp(6))")
                    .params(Arrays.asList(r.tenantId(), r.amount(), LocalDate.now(), temp, WalletService.key(temp), WalletController.blank(r.note()), r.amount(), actor, actor)).update(holder);
            id = holder.getKey().longValue();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That receipt number was already used");
        }
        BigDecimal after = wallet.change(r.tenantId(), "TOPUP", r.amount(), "Cash received", "TOPUP", id, actor);
        logs.audit("CASH", "WalletTopup", id, null, r);
        return Map.of("id", id, "balance", after);
    }

    /** A correction either way, with the reason. */
    @PostMapping("/adjust")
    @PreAuthorize("hasAuthority('PLT.WALLET.EDIT')")
    Map<String, Object> adjust(@Valid @RequestBody Adjust r) {
        owner();
        if (jdbc.sql("select count(*) from tenant where id = ? and not platform").param(r.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
        BigDecimal after = wallet.change(r.tenantId(), "ADJUST", r.amount(), r.note().trim(), "ADJUST", null, RequestContext.get().actor());
        logs.audit("ADJUST", "Wallet", r.tenantId(), null, r);
        return Map.of("balance", after);
    }

    // ---- the picture

    @GetMapping("/wallets")
    @PreAuthorize("hasAuthority('PLT.WALLET.VIEW')")
    List<Map<String, Object>> wallets() {
        owner();
        return jdbc.sql("""
                        select t.id tenantId, t.name organisation, coalesce(w.balance, 0) balance,
                               (select coalesce(sum(x.amount), 0) from wallet_txn x where x.tenant_id = t.id and x.kind = 'TOPUP') loaded,
                               (select coalesce(-sum(x.amount), 0) from wallet_txn x where x.tenant_id = t.id and x.kind = 'SPEND') spent,
                               (select count(*) from wallet_topup p where p.tenant_id = t.id and p.status = 'PENDING') pending
                        from tenant t left join tenant_wallet w on w.tenant_id = t.id where not t.platform order by t.name""").query().listOfRows();
    }

    @GetMapping("/wallets/{tenantId}/transactions")
    @PreAuthorize("hasAuthority('PLT.WALLET.VIEW')")
    List<Map<String, Object>> transactions(@PathVariable long tenantId) {
        owner();
        return jdbc.sql("select id, kind, amount, balance_after balanceAfter, description, created_by `by`, cast(created_at as char) `at` from wallet_txn where tenant_id = ? order by id desc limit 100")
                .param(tenantId).query().listOfRows();
    }

    @GetMapping("/summary")
    @PreAuthorize("hasAuthority('PLT.WALLET.VIEW')")
    Map<String, Object> summary() {
        owner();
        var row = jdbc.sql("""
                        select (select coalesce(sum(amount), 0) from wallet_txn where kind = 'TOPUP') loaded, (select coalesce(-sum(amount), 0) from wallet_txn where kind = 'SPEND') spent,
                               (select coalesce(sum(balance), 0) from tenant_wallet) held, (select count(*) from wallet_topup where status = 'PENDING') pending""").query().listOfRows().getFirst();
        Map<String, Object> out = new LinkedHashMap<>(row);
        out.put("smsPrice", WalletController.option(jdbc, "sms.defaultPrice"));
        out.put("emailPrice", WalletController.option(jdbc, "email.defaultPrice"));
        return out;
    }

    @PutMapping("/prices")
    @PreAuthorize("hasAuthority('PLT.WALLET.EDIT')")
    void prices(@Valid @RequestBody Prices p) {
        owner();
        jdbc.sql("replace into platform_option (option_key, option_value) values ('sms.defaultPrice', ?)").param(p.sms() == null ? "" : p.sms().toPlainString()).update();
        jdbc.sql("replace into platform_option (option_key, option_value) values ('email.defaultPrice', ?)").param(p.email() == null ? "" : p.email().toPlainString()).update();
        logs.audit("SAVE", "PlatformOption", "wallet.prices", null, p);
    }
}
