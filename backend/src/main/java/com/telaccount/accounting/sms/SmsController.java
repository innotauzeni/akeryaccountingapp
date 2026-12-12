package com.telaccount.accounting.sms;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.settings.SettingService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/** An organisation's own SMS: what it has left, messages to clients, what was sent and what became of it. */
@RestController
@RequestMapping("/api/sms")
class SmsController {
    record Send(@NotBlank @Pattern(regexp = "LIST|ARREARS|RUNNING|CUSTOMERS|SUPPLIERS|LOAN_CLIENTS") String audience, @Size(max = 60000) String numbers, @NotBlank @Size(max = 1600) String text,
                @PositiveOrZero @Max(3650) Integer minDaysLate) {
    }

    record Reminders(LocalDate date) {
    }

    private record Recipient(String phone, Map<String, String> values) {
    }

    private final JdbcClient jdbc;
    private final SmsService sms;
    private final SettingService settings;
    private final TaskExecutor executor;
    private final LogService logs;

    SmsController(JdbcClient jdbc, SmsService sms, SettingService settings, @Qualifier("applicationTaskExecutor") TaskExecutor executor, LogService logs) {
        this.jdbc = jdbc;
        this.sms = sms;
        this.settings = settings;
        this.executor = executor;
        this.logs = logs;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('COM.SMS.VIEW')")
    Map<String, Object> overview() {
        RequestContext c = RequestContext.get();
        SmsService.Account a = sms.account(c.tenantId());
        return Map.of("enabled", a.enabled(), "balance", a.balance(), "senderId", Objects.toString(a.sender(), ""),
                "perMessage", jdbc.sql("select option_value from platform_option where option_key = 'sms.defaultPrice'").query(String.class).optional().orElse(""));
    }

    /** What a message would cost, and to how many people, before anything is spent. */
    @PostMapping("/quote")
    @PreAuthorize("hasAuthority('COM.SMS.VIEW')")
    Map<String, Object> quote(@Valid @RequestBody Send r) {
        List<Recipient> people = recipients(r);
        int credits = 0;
        for (Recipient p : people) {
            credits += SmsService.segments(SmsService.fill(r.text(), p.values()));
        }
        long balance = sms.account(RequestContext.get().tenantId()).balance();
        return Map.of("recipients", people.size(), "credits", credits, "balance", balance, "enough", balance >= credits,
                "example", people.isEmpty() ? r.text() : SmsService.fill(r.text(), people.getFirst().values()));
    }

    @PostMapping("/send")
    @PreAuthorize("hasAuthority('COM.SMS.CREATE')")
    Map<String, Object> send(@Valid @RequestBody Send r) {
        RequestContext context = RequestContext.get();
        if (!sms.account(context.tenantId()).enabled()) {
            throw ApiException.forbidden("SMS is not switched on for your organisation. Contact your provider");
        }
        List<Recipient> people = recipients(r);
        if (people.isEmpty() || people.size() > 2000) {
            throw ApiException.bad("Choose between 1 and 2000 recipients with a mobile number");
        }
        List<Long> ids = new ArrayList<>();
        int refused = 0;
        String lastWhy = null;
        for (Recipient p : people) {
            try {
                long id = sms.queue(p.phone(), SmsService.fill(r.text(), p.values()), "MANUAL", null, null, null);
                if (id > 0) {
                    ids.add(id);
                }
            } catch (ApiException e) {
                refused++;
                lastWhy = e.getMessage();
                // Out of credits: nobody after this one can be queued either.
                if (e.getMessage() != null && e.getMessage().contains("credit")) {
                    break;
                }
            }
        }
        if (ids.size() <= 25) {
            ids.forEach(sms::deliver);
        } else {
            executor.execute(() -> {
                RequestContext.set(context);
                try {
                    ids.forEach(id -> {
                        try {
                            sms.deliver(id);
                        } catch (RuntimeException ignored) {
                            // each message records its own failure
                        }
                    });
                } finally {
                    RequestContext.clear();
                }
            });
        }
        logs.audit("SEND", "Sms", null, null, Map.of("audience", r.audience(), "queued", ids.size()));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("queued", ids.size());
        out.put("refused", refused);
        if (lastWhy != null) {
            out.put("reason", lastWhy);
        }
        return out;
    }

    @GetMapping("/messages")
    @PreAuthorize("hasAuthority('COM.SMS.VIEW')")
    Map<String, Object> messages(@RequestParam(required = false) String status, @RequestParam(required = false) String q, @RequestParam(defaultValue = "0") int page,
                                 @RequestParam(defaultValue = "25") int size) {
        RequestContext c = RequestContext.get();
        int limit = Math.max(1, Math.min(size, 200));
        String where = """
                 from sms_message where tenant_id = :tenant and company_id = :company and (:wide or branch_id is null or branch_id = :branch)
                   and (:status is null or status = :status) and (:q is null or to_number like concat('%', :q, '%') or body like concat('%', :q, '%'))""";
        var count = jdbc.sql("select count(*) " + where);
        var rows = jdbc.sql("select id, to_number toNumber, body, segments, status, purpose, error, created_by createdBy, cast(created_at as char) createdAt" + " " + where + " order by id desc limit :limit offset :offset");
        for (var s : List.of(count, rows)) {
            s.param("tenant", c.tenantId()).param("company", c.companyId()).param("wide", c.companyWide()).param("branch", c.branchId())
                    .param("status", status == null || status.isBlank() ? null : status).param("q", q == null || q.isBlank() ? null : q);
        }
        return Map.of("total", count.query(Long.class).single(), "items", rows.param("limit", limit).param("offset", Math.max(0, page) * limit).query().listOfRows());
    }

    /** Asks the gateways what became of this organisation's recent messages. */
    @PostMapping("/refresh")
    @PreAuthorize("hasAuthority('COM.SMS.VIEW')")
    Map<String, Integer> refresh() {
        return Map.of("changed", sms.refresh(RequestContext.get().tenantId()));
    }

    /** Sends the reminders that fall due on a day (today unless another day within a month is given). Safe to repeat: nobody is reminded twice. */
    @PostMapping("/reminders")
    @PreAuthorize("hasAuthority('COM.SMS.CREATE')")
    Map<String, Integer> reminders(@RequestBody(required = false) Reminders r) {
        LocalDate day = r == null || r.date() == null ? LocalDate.now() : r.date();
        if (day.isBefore(LocalDate.now().minusDays(31)) || day.isAfter(LocalDate.now().plusDays(31))) {
            throw ApiException.bad("Choose a day within a month of today");
        }
        return sms.runReminders(day);
    }

    // ---- who a message goes to

    private List<Recipient> recipients(Send r) {
        RequestContext c = RequestContext.get();
        String country = settings.effective(c.companyId(), c.branchId()).getOrDefault("sms.country", "263");
        String company = jdbc.sql("select name from company where id = ?").param(c.companyId()).query(String.class).single();
        Map<String, Recipient> byNumber = new LinkedHashMap<>();
        if (r.audience().equals("LIST")) {
            // Numbers are separated by commas or new lines, so one may contain spaces (+263 77 123 4567). A line of numbers split only by spaces still works.
            for (String token : Objects.toString(r.numbers(), "").split("[,;\\r\\n]+")) {
                String n = SmsService.normalise(token, country);
                List<String> found = n != null ? List.of(n) : Arrays.stream(token.trim().split("\\s+")).map(x -> SmsService.normalise(x, country)).filter(Objects::nonNull).toList();
                for (String each : found) {
                    byNumber.putIfAbsent(each, new Recipient(each, Map.of("company", company)));
                }
            }
            return new ArrayList<>(byNumber.values());
        }
        if (r.audience().equals("CUSTOMERS") || r.audience().equals("SUPPLIERS")) {
            var parties = jdbc.sql("select name, phone from party where tenant_id = ? and company_id = ? and kind = ? and active and not is_deleted and phone is not null and phone <> '' order by name")
                    .params(c.tenantId(), c.companyId(), r.audience().equals("CUSTOMERS") ? "CUSTOMER" : "SUPPLIER").query().listOfRows();
            for (var row : parties) {
                String n = SmsService.normalise((String) row.get("phone"), country);
                if (n != null) {
                    byNumber.putIfAbsent(n, new Recipient(n, Map.of("name", ((String) row.get("name")).trim().split("\\s+")[0], "company", company)));
                }
            }
            return new ArrayList<>(byNumber.values());
        }
        if (r.audience().equals("LOAN_CLIENTS")) {
            var clients = jdbc.sql("select full_name, phone from loan_client where tenant_id = ? and company_id = ? and (? or branch_id = ?) and status <> 'REJECTED' and phone is not null and phone <> '' order by full_name")
                    .params(c.tenantId(), c.companyId(), c.companyWide(), c.branchId()).query().listOfRows();
            for (var row : clients) {
                String n = SmsService.normalise((String) row.get("phone"), country);
                if (n != null) {
                    byNumber.putIfAbsent(n, new Recipient(n, Map.of("name", ((String) row.get("full_name")).trim().split("\\s+")[0], "company", company)));
                }
            }
            return new ArrayList<>(byNumber.values());
        }
        boolean arrears = r.audience().equals("ARREARS");
        var rows = jdbc.sql("""
                        select a.number, a.currency_code, cl.full_name, cl.phone, s.principal, s.arrears, s.days_in_arrears
                        from loan_snapshot s join loan_application a on a.id = s.application_id join loan_client cl on cl.id = a.client_id
                        where s.tenant_id = ? and s.company_id = ? and (? or s.branch_id = ?) and cl.phone is not null and cl.phone <> ''
                          and (? = false or (s.arrears > 0 and s.days_in_arrears >= ?)) order by s.days_in_arrears desc, a.id""")
                .params(c.tenantId(), c.companyId(), c.companyWide(), c.branchId(), arrears, r.minDaysLate() == null ? 1 : r.minDaysLate()).query().listOfRows();
        for (var row : rows) {
            String n = SmsService.normalise((String) row.get("phone"), country);
            if (n == null) {
                continue;
            }
            String currency = (String) row.get("currency_code");
            byNumber.putIfAbsent(n, new Recipient(n, Map.of("name", ((String) row.get("full_name")).trim().split("\\s+")[0], "loan", (String) row.get("number"),
                    "arrears", currency + " " + String.format("%,.2f", (BigDecimal) row.get("arrears")), "balance", currency + " " + String.format("%,.2f", (BigDecimal) row.get("principal")),
                    "days", String.valueOf(row.get("days_in_arrears")), "company", company)));
        }
        return new ArrayList<>(byNumber.values());
    }
}
