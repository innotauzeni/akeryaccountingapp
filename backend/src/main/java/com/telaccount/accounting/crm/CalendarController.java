package com.telaccount.accounting.crm;

import com.telaccount.accounting.mail.CompanyMail;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.security.TokenService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.security.SecureRandom;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * Emailing leads from the company's mail server, and follow-ups as a calendar: a file to import, or a private address
 * that Google Calendar, Outlook and phones can subscribe to.
 */
@RestController
class CalendarController {
    record Message(@NotBlank @Size(max = 200) String subject, @NotBlank @Size(max = 5000) String text) {
    }

    private record Event(long id, String kind, String subject, LocalDate dueDate, String about) {
    }

    private final JdbcClient jdbc;
    private final CompanyMail mail;
    private final LogService logs;
    private final SecureRandom random = new SecureRandom();

    CalendarController(JdbcClient jdbc, CompanyMail mail, LogService logs) {
        this.jdbc = jdbc;
        this.mail = mail;
        this.logs = logs;
    }

    /** Only ever to the address on the lead, so this cannot be used to write to anyone else. */
    @PostMapping("/api/crm/leads/{id}/email")
    @PreAuthorize("hasAuthority('CRM.LEAD.EDIT')")
    void email(@PathVariable long id, @Valid @RequestBody Message message) {
        RequestContext c = RequestContext.get();
        String to = jdbc.sql("select email from crm_lead where id = ? and company_id = ? and tenant_id = ? and email is not null and email <> ''")
                .params(id, c.companyId(), c.tenantId()).query(String.class).optional()
                .orElseThrow(() -> ApiException.bad("This lead has no email address"));
        mail.send(to, message.subject(), message.text());
        jdbc.sql("insert into crm_activity (tenant_id, company_id, kind, subject, due_date, done_at, outcome, owner, lead_id, created_at) "
                        + "values (?, ?, 'EMAIL', ?, ?, utc_timestamp(6), 'Sent', ?, ?, utc_timestamp(6))")
                .params(c.tenantId(), c.companyId(), message.subject(), LocalDate.now(), c.actor(), id).update();
        jdbc.sql("update crm_lead set scored_at = null where id = ?").param(id).update();
        logs.audit("EMAIL", "Lead", id, null, Map.of("subject", message.subject()));
    }

    @GetMapping("/api/crm/calendar.ics")
    @PreAuthorize("hasAuthority('CRM.ACTIVITY.VIEW')")
    ResponseEntity<String> download() {
        RequestContext c = RequestContext.get();
        return ics(c.tenantId(), c.companyId(), c.actor());
    }

    /** A new address each time; the one before stops working. */
    @PostMapping("/api/crm/calendar-link")
    @PreAuthorize("hasAuthority('CRM.ACTIVITY.VIEW')")
    Map<String, String> link() {
        RequestContext c = RequestContext.get();
        byte[] bytes = new byte[24];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        jdbc.sql("delete from crm_calendar_link where company_id = ? and owner = ?").params(c.companyId(), c.actor()).update();
        jdbc.sql("insert into crm_calendar_link (token_hash, tenant_id, company_id, owner, created_at) values (?, ?, ?, ?, utc_timestamp(6))")
                .params(TokenService.hash(token), c.tenantId(), c.companyId(), c.actor()).update();
        logs.audit("CREATE", "CalendarLink", c.userId(), null, null);
        return Map.of("path", "/api/public/calendar/" + token);
    }

    /** Calendar programs cannot sign in: the long random address is the key. It stops with the person's account. */
    @GetMapping("/api/public/calendar/{token}")
    ResponseEntity<String> feed(@PathVariable String token) {
        record Link(long tenantId, long companyId, String owner) {
        }
        Link link = jdbc.sql("select l.tenant_id, l.company_id, l.owner from crm_calendar_link l join app_user u on u.email = l.owner and u.active "
                        + "join tenant t on t.id = l.tenant_id and t.active where l.token_hash = ?")
                .param(TokenService.hash(token)).query(Link.class).optional().orElseThrow(ApiException::notFound);
        return ics(link.tenantId(), link.companyId(), link.owner());
    }

    private ResponseEntity<String> ics(long tenant, long company, String owner) {
        List<Event> events = jdbc.sql("""
                        select a.id, a.kind, a.subject, a.due_date, coalesce(o.title, p.name, l.name) about from crm_activity a
                        left join crm_lead l on l.id = a.lead_id left join crm_opportunity o on o.id = a.opportunity_id left join party p on p.id = a.party_id
                        where a.tenant_id = ? and a.company_id = ? and a.owner = ? and a.done_at is null order by a.due_date limit 500""")
                .params(tenant, company, owner).query(Event.class).list();
        DateTimeFormatter day = DateTimeFormatter.BASIC_ISO_DATE;
        StringBuilder out = new StringBuilder("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Akery Accounting//CRM//EN\r\nX-WR-CALNAME:Follow-ups\r\n");
        for (Event e : events) {
            out.append("BEGIN:VEVENT\r\nUID:followup-").append(e.id()).append("@akery\r\nDTSTAMP:").append(day.format(e.dueDate())).append("T000000Z\r\n")
                    .append("DTSTART;VALUE=DATE:").append(day.format(e.dueDate())).append("\r\nDTEND;VALUE=DATE:").append(day.format(e.dueDate().plusDays(1)))
                    .append("\r\nSUMMARY:").append(escape(e.kind() + ": " + e.subject() + (e.about() == null ? "" : " (" + e.about() + ")")))
                    .append("\r\nEND:VEVENT\r\n");
        }
        out.append("END:VCALENDAR\r\n");
        return ResponseEntity.ok().header("Content-Type", "text/calendar; charset=utf-8")
                .header("Content-Disposition", "attachment; filename=follow-ups.ics").header("Cache-Control", "no-store").body(out.toString());
    }

    private static String escape(String text) {
        return text.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replaceAll("\\r?\\n|\\r", "\\\\n");
    }
}
