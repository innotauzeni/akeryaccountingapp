package com.telaccount.accounting.crm;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

import java.net.URI;
import java.util.*;

/**
 * Enquiry forms that make leads by themselves. Each form has a secret address; a website (or anything that can post to an address) sends the visitor's
 * name, phone, email and message there, and a lead appears for the right salesperson, with a follow-up due today. Someone who is already a lead or a customer
 * is not added twice: the new enquiry is noted on them instead. Spam is kept out by a hidden field bots fill in, and by limits on how fast any one
 * computer, or one form, can send.
 */
@RestController
@RequestMapping("/api")
@Transactional
class CrmCaptureController {
    private static final int PER_IP_PER_HOUR = 30, PER_FORM_PER_HOUR = 600;

    record Form(@NotBlank @Size(max = 80) String name, @NotBlank @Size(max = 60) String source, Long teamId, @Size(max = 190) String owner,
                @Size(max = 300) String thankYouUrl, Boolean active) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final LeadScoring scoring;

    CrmCaptureController(JdbcClient jdbc, LogService logs, LeadScoring scoring) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.scoring = scoring;
    }

    // ---- setting them up

    @GetMapping("/crm/captures")
    @PreAuthorize("hasAuthority('CRM.TEAM.VIEW')")
    List<Map<String, Object>> list() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select f.id, f.name, f.source, f.team_id teamId, t.name teamName, f.owner, f.thank_you_url thankYouUrl, f.active, f.leads, f.token_prefix tokenPrefix, "
                        + "cast(f.last_used_at as char) lastUsedAt from crm_capture f left join crm_team t on t.id = f.team_id where f.company_id = ? and f.tenant_id = ? order by f.name")
                .params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    /** The secret is in the answer once. Only a fingerprint of it is kept, so it cannot be shown again; make a new one instead. */
    @PostMapping("/crm/captures")
    @PreAuthorize("hasAuthority('CRM.TEAM.EDIT')")
    Map<String, Object> create(@Valid @RequestBody Form r) {
        RequestContext c = RequestContext.get();
        check(r);
        String token = CrmTokens.create();
        try {
            jdbc.sql("insert into crm_capture (tenant_id, company_id, name, source, token_hash, token_prefix, team_id, owner, thank_you_url, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), r.name().trim(), r.source().trim(), CrmTokens.hash(token), CrmTokens.prefix(token), r.teamId(), blank(r.owner()), blank(r.thankYouUrl()), c.actor())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("A form with that name already exists");
        }
        long id = jdbc.sql("select last_insert_id()").query(Long.class).single();
        logs.audit("CREATE", "CrmCapture", id, null, r);
        return Map.of("id", id, "token", token);
    }

    @PutMapping("/crm/captures/{id}")
    @PreAuthorize("hasAuthority('CRM.TEAM.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody Form r) {
        own(id);
        check(r);
        try {
            jdbc.sql("update crm_capture set name = ?, source = ?, team_id = ?, owner = ?, thank_you_url = ?, active = coalesce(?, active) where id = ?")
                    .params(Arrays.asList(r.name().trim(), r.source().trim(), r.teamId(), blank(r.owner()), blank(r.thankYouUrl()), r.active(), id)).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("A form with that name already exists");
        }
        logs.audit("UPDATE", "CrmCapture", id, null, r);
    }

    @PostMapping("/crm/captures/{id}/new-secret")
    @PreAuthorize("hasAuthority('CRM.TEAM.EDIT')")
    Map<String, Object> newSecret(@PathVariable long id) {
        own(id);
        String token = CrmTokens.create();
        jdbc.sql("update crm_capture set token_hash = ?, token_prefix = ? where id = ?").params(CrmTokens.hash(token), CrmTokens.prefix(token), id).update();
        logs.audit("ROTATE", "CrmCapture", id, null, null);
        return Map.of("token", token);
    }

    @DeleteMapping("/crm/captures/{id}")
    @PreAuthorize("hasAuthority('CRM.TEAM.EDIT')")
    void remove(@PathVariable long id) {
        own(id);
        jdbc.sql("delete from crm_capture where id = ?").param(id).update();
        logs.audit("DELETE", "CrmCapture", id, null, null);
    }

    // ---- what a visitor's form sends

    @PostMapping(value = "/public/crm-capture/{token}", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<?> fromJson(@PathVariable String token, @RequestBody JsonNode body) {
        Map<String, String> fields = new HashMap<>();
        body.properties().forEach(e -> fields.put(e.getKey().toLowerCase(Locale.ROOT), e.getValue().isValueNode() ? e.getValue().asString("") : ""));
        return receive(token, fields, false);
    }

    @PostMapping(value = "/public/crm-capture/{token}", consumes = {MediaType.APPLICATION_FORM_URLENCODED_VALUE, MediaType.MULTIPART_FORM_DATA_VALUE})
    ResponseEntity<?> fromForm(@PathVariable String token, @RequestParam Map<String, String> params) {
        Map<String, String> fields = new HashMap<>();
        params.forEach((k, v) -> fields.put(k.toLowerCase(Locale.ROOT), v));
        return receive(token, fields, true);
    }

    private ResponseEntity<?> receive(String token, Map<String, String> f, boolean browser) {
        Map<String, Object> form = jdbc.sql("select id, tenant_id, company_id, source, name, team_id, owner, thank_you_url, next_pick, created_by from crm_capture where token_hash = ? and active")
                .param(CrmTokens.hash(token.trim())).query().listOfRows().stream().findFirst().orElse(null);
        if (form == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).build();
        }
        long id = ((Number) form.get("id")).longValue(), tenant = ((Number) form.get("tenant_id")).longValue(), company = ((Number) form.get("company_id")).longValue();
        String ip = RequestContext.get().client().ip() == null ? "unknown" : RequestContext.get().client().ip();
        if (count("CAPTURE", ip) >= PER_IP_PER_HOUR || count("CAP" + id, "*") >= PER_FORM_PER_HOUR) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many enquiries just now. Please try again later");
        }
        record("CAPTURE", ip);
        record("CAP" + id, "*");
        // a hidden field that people never see and robots fill in
        if (!first(f, "website", "_gotcha", "hp", "url").isEmpty()) {
            return done(form, browser);
        }
        String name = CrmTokens.clean(first(f, "name", "full_name", "fullname"), 150), contact = CrmTokens.clean(first(f, "contact", "contact_person"), 150),
                phone = CrmTokens.clean(first(f, "phone", "tel", "mobile", "cell"), 60), email = CrmTokens.clean(first(f, "email", "e-mail"), 190),
                message = CrmTokens.clean(first(f, "message", "notes", "comments", "enquiry", "details"), 1000);
        if (name == null || name.isEmpty() || (phone.isEmpty() && email.isEmpty())) {
            throw ApiException.bad("Please give your name and a phone number or email address");
        }
        if (!email.isEmpty() && !email.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) {
            throw ApiException.bad("That email address does not look right");
        }
        String source = (String) form.get("source");
        String owner = assign(form, id, tenant, company);
        String digits = phone.replaceAll("[^0-9]", "");
        digits = digits.length() < 7 ? "" : digits.substring(Math.max(0, digits.length() - 9));
        String mail = email.toLowerCase(Locale.ROOT);
        Long lead = jdbc.sql("select id from crm_lead where company_id = ? and tenant_id = ? and ((? <> '' and lower(email) = ?) or (? <> '' and phone is not null and right(regexp_replace(phone, '[^0-9]', ''), 9) = ?)) order by id desc limit 1")
                .params(company, tenant, mail, mail, digits, digits).query(Long.class).optional().orElse(null);
        Long party = lead != null ? null : jdbc.sql("select id from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and not is_deleted and ((? <> '' and lower(email) = ?) or (? <> '' and phone is not null and right(regexp_replace(phone, '[^0-9]', ''), 9) = ?)) order by id desc limit 1")
                .params(company, tenant, mail, mail, digits, digits).query(Long.class).optional().orElse(null);
        String about = "Enquiry from the form \"" + form.get("name") + "\"" + (message == null || message.isEmpty() ? "" : ": " + message);
        if (lead != null) {
            String existing = jdbc.sql("select owner from crm_lead where id = ?").param(lead).query(String.class).optional().orElse(owner);
            owner = existing == null ? owner : existing;
            jdbc.sql("insert into crm_note (tenant_id, company_id, lead_id, body, created_by, created_at) values (?, ?, ?, ?, ?, utc_timestamp(6))").params(tenant, company, lead, about, "web form").update();
        } else if (party != null) {
            jdbc.sql("insert into crm_note (tenant_id, company_id, party_id, body, created_by, created_at) values (?, ?, ?, ?, ?, utc_timestamp(6))").params(tenant, company, party, about, "web form").update();
        } else {
            jdbc.sql("insert into crm_lead (tenant_id, company_id, name, contact, phone, email, source, owner, status, notes, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, 'NEW', ?, utc_timestamp(6))")
                    .params(Arrays.asList(tenant, company, name, contact == null || contact.isEmpty() ? null : contact, phone.isEmpty() ? null : phone, email.isEmpty() ? null : email, source, owner,
                            message == null || message.isEmpty() ? null : message)).update();
            lead = jdbc.sql("select last_insert_id()").query(Long.class).single();
            jdbc.sql("update crm_capture set leads = leads + 1 where id = ?").param(id).update();
        }
        jdbc.sql("insert into crm_activity (tenant_id, company_id, kind, subject, due_date, owner, lead_id, party_id, created_at) values (?, ?, 'CALL', ?, utc_date(), ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(tenant, company, CrmTokens.clean("Call " + name + " (web enquiry)", 200), owner, lead, party)).update();
        jdbc.sql("update crm_capture set last_used_at = utc_timestamp(6) where id = ?").param(id).update();
        if (lead != null) {
            scoring.changed(lead);
        }
        return done(form, browser);
    }

    /** The salesperson who gets the lead: the form's own person, else the next one in turn in its team, else whoever made the form. */
    private String assign(Map<String, Object> form, long id, long tenant, long company) {
        if (form.get("owner") != null) {
            return (String) form.get("owner");
        }
        if (form.get("team_id") != null) {
            jdbc.sql("select next_pick from crm_capture where id = ? for update").param(id).query(Integer.class).single();
            List<String> members = jdbc.sql("select m.email from crm_team_member m join app_user u on u.tenant_id = m.tenant_id and lower(u.email) = lower(m.email) and u.active and not u.is_deleted "
                    + "where m.team_id = ? order by m.id").param(form.get("team_id")).query(String.class).list();
            if (!members.isEmpty()) {
                int pick = ((Number) form.get("next_pick")).intValue();
                jdbc.sql("update crm_capture set next_pick = ? where id = ?").params((pick + 1) % 1_000_000, id).update();
                return members.get(Math.floorMod(pick, members.size()));
            }
        }
        return (String) form.get("created_by");
    }

    private ResponseEntity<?> done(Map<String, Object> form, boolean browser) {
        if (!browser) {
            return ResponseEntity.ok(Map.of("ok", true));
        }
        String to = (String) form.get("thank_you_url");
        if (to != null && !to.isBlank()) {
            return ResponseEntity.status(HttpStatus.SEE_OTHER).header(HttpHeaders.LOCATION, URI.create(to).toString()).build();
        }
        return ResponseEntity.ok().contentType(MediaType.TEXT_HTML)
                .body("<!doctype html><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Thank you</title>"
                        + "<body style=\"font-family:sans-serif;text-align:center;padding:4rem\"><h1>Thank you</h1><p>We have your details and will be in touch soon.</p></body>");
    }

    // ---- helpers

    private void check(Form r) {
        RequestContext c = RequestContext.get();
        if (r.thankYouUrl() != null && !r.thankYouUrl().isBlank() && !r.thankYouUrl().trim().matches("^https?://[^\\s]+$")) {
            throw ApiException.bad("The thank-you page must be a web address starting with http:// or https://");
        }
        if (r.owner() != null && !r.owner().isBlank() && jdbc.sql("select count(*) from app_user where tenant_id = ? and lower(email) = lower(?) and active and not is_deleted and system_owner = 0")
                .params(c.tenantId(), r.owner().trim()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your own users");
        }
        if (r.teamId() != null && jdbc.sql("select count(*) from crm_team where id = ? and company_id = ? and tenant_id = ?").params(r.teamId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your own teams");
        }
    }

    private void own(long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from crm_capture where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
    }

    private long count(String kind, String ip) {
        return jdbc.sql("select count(*) from throttle_event where kind = ? and ip_address = ? and created_at > utc_timestamp(6) - interval 60 minute").params(kind, ip).query(Long.class).single();
    }

    private void record(String kind, String ip) {
        jdbc.sql("insert into throttle_event (kind, ip_address, created_at) values (?, ?, utc_timestamp(6))").params(kind, ip).update();
        jdbc.sql("delete from throttle_event where created_at < utc_timestamp(6) - interval 1 day limit 100").update();
    }

    private static String first(Map<String, String> f, String... keys) {
        for (String k : keys) {
            String v = f.get(k);
            if (v != null && !v.isBlank()) {
                return v;
            }
        }
        return "";
    }

    private static String blank(String v) {
        return v == null || v.isBlank() ? null : v.trim();
    }
}
