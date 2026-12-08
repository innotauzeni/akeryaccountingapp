package com.telaccount.accounting.banking;

import com.telaccount.accounting.identity.application.AccessGuard;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.security.TokenService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Bank statements brought into the system, from a file or pushed by another system with a system key, and matched to
 * ledger entries. Amounts are in the bank account's own currency; money in is positive. Nothing here posts to the
 * ledger: money not yet recorded is entered as a normal cash document and then matched.
 */
@RestController
@RequestMapping("/api/bank-statements")
@Transactional
class StatementController {
    /** Days a bank may take between our entry and its own. */
    private static final int WINDOW = 7;

    record Incoming(@NotNull LocalDate date, @NotBlank @Size(max = 250) String description, @Size(max = 100) String reference,
                    @NotNull @Digits(integer = 15, fraction = 4) BigDecimal amount) {
    }

    record Import(@NotNull Long accountId, @NotEmpty @Size(max = 5000) List<@Valid @NotNull Incoming> lines) {
    }

    record Match(List<@NotNull Long> journalLineIds, Long cashDocumentId) {
    }

    record Entry(Long id, LocalDate date, String number, String description, String reference, BigDecimal amount) {
    }

    record Line(Long id, LocalDate date, String description, String reference, BigDecimal amount, String status,
                List<String> matched, List<Long> suggestions, Long suggestedAccountId) {
    }

    record Sheet(String currency, List<Line> lines, List<Entry> unmatched) {
    }

    private record Stored(Long id, Long accountId, LocalDate lineDate, String description, String reference, BigDecimal amount, String status) {
    }

    private final JdbcClient jdbc;
    private final AccessGuard guard;
    private final LogService logs;

    StatementController(JdbcClient jdbc, AccessGuard guard, LogService logs) {
        this.jdbc = jdbc;
        this.guard = guard;
        this.logs = logs;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('CSH.RECON.VIEW')")
    Sheet sheet(@RequestParam long accountId) {
        String currency = currency(accountId);
        List<Entry> open = unmatched(accountId, currency);
        Map<Long, List<String>> matched = new HashMap<>();
        jdbc.sql("""
                        select m.statement_line_id, j.journal_number from bank_statement_match m
                        join journal_line l on l.id = m.journal_line_id join journal j on j.id = l.journal_id
                        join bank_statement_line s on s.id = m.statement_line_id
                        where s.tenant_id = ? and s.company_id = ? and s.account_id = ?""")
                .params(tenant(), company(), accountId)
                .query(rs -> {
                    matched.computeIfAbsent(rs.getLong(1), k -> new ArrayList<>()).add(rs.getString(2));
                });
        // What the same kind of transaction was posted to last time.
        Map<String, Long> habits = new HashMap<>();
        jdbc.sql("select description, posted_account_id from bank_statement_line where tenant_id = ? and company_id = ? "
                        + "and posted_account_id is not null order by id")
                .params(tenant(), company()).query(rs -> {
                    habits.put(pattern(rs.getString(1)), rs.getLong(2));
                });
        // Everything still to deal with, plus the latest of what is done.
        List<Stored> stored = new ArrayList<>(stored(accountId, "status = 'OPEN' order by line_date, id limit 2000"));
        stored.addAll(stored(accountId, "status <> 'OPEN' order by line_date desc, id desc limit 200"));
        List<Line> lines = stored.stream().map(s -> new Line(s.id(), s.lineDate(), s.description(), s.reference(), s.amount(), s.status(),
                matched.getOrDefault(s.id(), List.of()),
                s.status().equals("OPEN") ? candidates(s, open).stream().map(Entry::id).limit(5).toList() : List.of(),
                s.status().equals("OPEN") ? habits.get(pattern(s.description())) : null)).toList();
        return new Sheet(currency, lines, open);
    }

    @PostMapping
    @PreAuthorize("hasAuthority('CSH.RECON.CREATE')")
    Map<String, Integer> importLines(@Valid @RequestBody Import body) {
        guard.requireCompanyWide();
        currency(body.accountId());
        Map<String, Integer> seen = new HashMap<>();
        int added = 0, duplicates = 0;
        for (Incoming in : body.lines()) {
            if (in.amount().signum() == 0) {
                continue;
            }
            String reference = in.reference() == null ? "" : in.reference().trim();
            String key = in.date() + "|" + in.amount().stripTrailingZeros().toPlainString() + "|" + in.description().trim() + "|" + reference;
            // Two identical charges on one day are both real; the same file loaded twice adds nothing.
            int occurrence = seen.merge(key, 1, Integer::sum);
            int inserted = jdbc.sql("""
                            insert ignore into bank_statement_line (tenant_id, company_id, account_id, line_date, description, reference,
                              amount, fingerprint, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                    .params(tenant(), company(), body.accountId(), in.date(), in.description().trim(), reference, in.amount(),
                            TokenService.hash(key + "|" + occurrence), RequestContext.get().actor())
                    .update();
            added += inserted;
            duplicates += 1 - inserted;
        }
        int matched = autoMatch(body.accountId());
        logs.audit("IMPORT", "BankStatement", body.accountId(), null, Map.of("added", added, "duplicates", duplicates, "matched", matched));
        return Map.of("added", added, "duplicates", duplicates, "matched", matched);
    }

    @PostMapping("/auto-match")
    @PreAuthorize("hasAuthority('CSH.RECON.CREATE')")
    Map<String, Integer> match(@RequestParam long accountId) {
        guard.requireCompanyWide();
        return Map.of("matched", autoMatch(accountId));
    }

    @PostMapping("/{id}/match")
    @PreAuthorize("hasAuthority('CSH.RECON.CREATE')")
    void match(@PathVariable long id, @Valid @RequestBody Match body) {
        guard.requireCompanyWide();
        Stored line = line(id);
        if (!line.status().equals("OPEN")) {
            throw ApiException.bad("That statement line is already dealt with");
        }
        Map<Long, Entry> open = unmatched(line.accountId(), currency(line.accountId())).stream()
                .collect(Collectors.toMap(Entry::id, e -> e));
        Set<Long> ids = new LinkedHashSet<>(body.journalLineIds() == null ? List.of() : body.journalLineIds());
        Long contra = null;
        if (body.cashDocumentId() != null) {
            long journal = jdbc.sql("select journal_id from cash_document where id = ? and company_id = ? and tenant_id = ?")
                    .params(body.cashDocumentId(), company(), tenant()).query(Long.class).optional().orElseThrow(ApiException::notFound);
            ids.addAll(jdbc.sql("select id from journal_line where journal_id = ? and account_id = ? and tenant_id = ?")
                    .params(journal, line.accountId(), tenant()).query(Long.class).list());
            contra = jdbc.sql("select account_id from journal_line where journal_id = ? and account_id <> ? and tenant_id = ? order by line_no limit 1")
                    .params(journal, line.accountId(), tenant()).query(Long.class).optional().orElse(null);
        }
        if (ids.isEmpty() || !open.keySet().containsAll(ids)) {
            throw ApiException.bad("Choose entries of this account that are not matched or reconciled yet");
        }
        BigDecimal total = ids.stream().map(i -> open.get(i).amount()).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (total.compareTo(line.amount()) != 0) {
            throw ApiException.bad("The chosen entries add up to " + total.stripTrailingZeros().toPlainString() + ", not "
                    + line.amount().stripTrailingZeros().toPlainString());
        }
        ids.forEach(entry -> link(id, entry));
        jdbc.sql("update bank_statement_line set status = 'MATCHED', posted_account_id = ? where id = ?")
                .params(Arrays.asList(contra, id)).update();
    }

    @PostMapping("/{id}/unmatch")
    @PreAuthorize("hasAuthority('CSH.RECON.CREATE')")
    void unmatch(@PathVariable long id) {
        guard.requireCompanyWide();
        line(id);
        if (jdbc.sql("select count(*) from bank_statement_match m join journal_line l on l.id = m.journal_line_id "
                + "where m.statement_line_id = ? and l.reconciliation_id is not null").param(id).query(Long.class).single() > 0) {
            throw ApiException.bad("This is part of a completed reconciliation. Reopen that first");
        }
        jdbc.sql("delete from bank_statement_match where statement_line_id = ?").param(id).update();
        jdbc.sql("update bank_statement_line set status = 'OPEN', posted_account_id = null where id = ?").param(id).update();
    }

    /** Set a line aside, or bring it back. */
    @PostMapping("/{id}/ignore")
    @PreAuthorize("hasAuthority('CSH.RECON.CREATE')")
    void ignore(@PathVariable long id) {
        guard.requireCompanyWide();
        Stored line = line(id);
        if (line.status().equals("MATCHED")) {
            throw ApiException.bad("Unmatch it first");
        }
        jdbc.sql("update bank_statement_line set status = ? where id = ?")
                .params(line.status().equals("OPEN") ? "IGNORED" : "OPEN", id).update();
        logs.audit("UPDATE", "BankStatement", id, line.status(), line.status().equals("OPEN") ? "IGNORED" : "OPEN");
    }

    /** Takes out lines imported by mistake. Matched lines stay. */
    @DeleteMapping
    @PreAuthorize("hasAuthority('CSH.RECON.CREATE')")
    void clear(@RequestParam long accountId) {
        guard.requireCompanyWide();
        int removed = jdbc.sql("delete from bank_statement_line where tenant_id = ? and company_id = ? and account_id = ? and status <> 'MATCHED'")
                .params(tenant(), company(), accountId).update();
        logs.audit("DELETE", "BankStatement", accountId, Map.of("lines", removed), null);
    }

    /** Matches only where there is no doubt: one entry of that amount close by, or one that quotes the reference. */
    private int autoMatch(long accountId) {
        List<Entry> open = new ArrayList<>(unmatched(accountId, currency(accountId)));
        List<Stored> lines = stored(accountId, "status = 'OPEN' order by line_date, id limit 5000");
        Set<Long> done = new HashSet<>();
        for (Stored s : lines) {
            List<Entry> near = candidates(s, open);
            List<Entry> quoted = near.stream().filter(e -> quotes(s, e)).toList();
            Entry chosen = quoted.size() == 1 ? quoted.getFirst() : quoted.isEmpty() && near.size() == 1 ? near.getFirst() : null;
            // Two statement lines competing for one entry is doubt too.
            if (chosen == null || quoted.isEmpty() && lines.stream().anyMatch(o -> o != s && !done.contains(o.id()) && candidates(o, List.of(chosen)).size() == 1)) {
                continue;
            }
            link(s.id(), chosen.id());
            jdbc.sql("update bank_statement_line set status = 'MATCHED' where id = ?").param(s.id()).update();
            open.remove(chosen);
            done.add(s.id());
        }
        return done.size();
    }

    private static List<Entry> candidates(Stored s, List<Entry> open) {
        return open.stream()
                .filter(e -> e.amount().compareTo(s.amount()) == 0 && Math.abs(ChronoUnit.DAYS.between(e.date(), s.lineDate())) <= WINDOW)
                .sorted(Comparator.<Entry, Boolean>comparing(e -> !quotes(s, e))
                        .thenComparing(e -> Math.abs(ChronoUnit.DAYS.between(e.date(), s.lineDate()))))
                .toList();
    }

    private static boolean quotes(Stored s, Entry e) {
        String text = (s.description() + " " + s.reference()).toUpperCase(Locale.ROOT);
        return text.contains(e.number().toUpperCase(Locale.ROOT))
                || e.reference() != null && e.reference().trim().length() >= 4 && text.contains(e.reference().trim().toUpperCase(Locale.ROOT));
    }

    /** "ZIPIT 00123 from J MOYO" and "ZIPIT 00987 from J MOYO" are the same kind of transaction. */
    private static String pattern(String description) {
        return description.toUpperCase(Locale.ROOT).replaceAll("[0-9]+", "#").replaceAll("\\s+", " ").trim();
    }

    private List<Stored> stored(long accountId, String rest) {
        return jdbc.sql("select id, account_id, line_date, description, reference, amount, status from bank_statement_line "
                        + "where tenant_id = ? and company_id = ? and account_id = ? and " + rest)
                .params(tenant(), company(), accountId).query(Stored.class).list();
    }

    private Stored line(long id) {
        return jdbc.sql("select id, account_id, line_date, description, reference, amount, status from bank_statement_line "
                        + "where id = ? and tenant_id = ? and company_id = ? for update")
                .params(id, tenant(), company()).query(Stored.class).optional().orElseThrow(ApiException::notFound);
    }

    private void link(long statementLine, long journalLine) {
        jdbc.sql("insert into bank_statement_match (statement_line_id, journal_line_id, tenant_id) values (?, ?, ?)")
                .params(statementLine, journalLine, tenant()).update();
    }

    private List<Entry> unmatched(long accountId, String currency) {
        String base = jdbc.sql("select base_currency from company where id = ? and tenant_id = ?")
                .params(company(), tenant()).query(String.class).single();
        boolean own = !currency.equals(base);
        return jdbc.sql("select l.id, j.journal_date date, j.journal_number number, coalesce(l.description, j.description) description, "
                        + "j.reference, " + (own ? "l.debit - l.credit" : "l.base_debit - l.base_credit") + " amount "
                        + "from journal_line l join journal j on j.id = l.journal_id "
                        + "where j.tenant_id = :tenant and j.company_id = :company and l.account_id = :account and l.reconciliation_id is null "
                        + "and j.status in ('POSTED', 'REVERSED') " + (own ? "and j.currency_code = :currency " : "")
                        + "and not exists (select 1 from bank_statement_match m where m.journal_line_id = l.id) "
                        + "order by j.journal_date desc, l.id desc limit 3000")
                .param("tenant", tenant()).param("company", company()).param("account", accountId).param("currency", currency)
                .query(Entry.class).list();
    }

    /** The currency the bank states this account in. */
    private String currency(long accountId) {
        return jdbc.sql("""
                        select coalesce((select b.currency_code from bank_account b where b.account_id = a.id limit 1), a.currency_code, c.base_currency)
                        from account a join company c on c.id = a.company_id
                        where a.id = ? and a.company_id = ? and a.tenant_id = ? and a.account_type = 'ASSET' and a.postable""")
                .params(accountId, company(), tenant()).query(String.class).optional()
                .orElseThrow(() -> ApiException.bad("Choose a bank or cash account of this company"));
    }

    private static long tenant() {
        return RequestContext.get().tenantId();
    }

    private static long company() {
        return RequestContext.get().companyId();
    }
}
