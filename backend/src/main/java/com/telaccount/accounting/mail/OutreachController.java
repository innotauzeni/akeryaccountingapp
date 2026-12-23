package com.telaccount.accounting.mail;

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

import java.time.LocalTime;
import java.util.*;

/** System owner: prospects from Excel or CSV, marketing campaigns, and the days and hours a demo can be booked. */
@RestController
@RequestMapping("/api/platform/outreach")
@Transactional
class OutreachController {
    record Row(@Size(max = 190) String name, @Size(max = 190) String category, @Size(max = 120) String city, @Size(max = 300) String address, @Size(max = 80) String phone, @Size(max = 250) String website,
               @Size(max = 4000) String email) {
    }

    record Import(@NotBlank @Size(max = 120) String listName, @NotNull @Size(max = 20000) List<Row> rows) {
    }

    record Edit(@Pattern(regexp = "NEW|CONTACTED|REPLIED|DEMO_BOOKED|DEMO_DONE|NOT_INTERESTED|UNSUBSCRIBED|BOUNCED") String status, @Size(max = 500) String note) {
    }

    record Campaign(@NotBlank @Size(max = 120) String name, @NotBlank @Size(max = 200) String subject, @NotBlank @Size(max = 10000) String body, Long listId, @Size(max = 100) String categoryFilter,
                    @Size(max = 100) String cityFilter, @Size(max = 100) String fromName, @Email @Size(max = 190) String replyTo) {
    }

    record Test(@NotBlank @Email String to) {
    }

    record Settings(@NotBlank @Pattern(regexp = "[1-7](,[1-7])*") String days, @NotBlank @Pattern(regexp = "\\d\\d:\\d\\d") String start, @NotBlank @Pattern(regexp = "\\d\\d:\\d\\d") String end,
                    @Min(15) @Max(120) int minutes, @Min(0) @Max(168) int notice, @Min(1) @Max(90) int horizon, @Min(1) @Max(1000) int daily, @Min(1) @Max(20) int perRun,
                    @NotBlank @Size(max = 190) String meeting, @NotBlank @Size(max = 190) String signature) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final OutreachService outreach;

    OutreachController(JdbcClient jdbc, LogService logs, OutreachService outreach) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.outreach = outreach;
    }

    private static void requireOwner() {
        if (!RequestContext.get().owner()) {
            throw ApiException.forbidden("Only the system owner can do this");
        }
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    // ---- lists and prospects

    @GetMapping("/lists")
    @PreAuthorize("hasAuthority('PLT.PROSPECT.VIEW')")
    List<Map<String, Object>> lists() {
        requireOwner();
        return jdbc.sql("""
                        select l.id, l.name, l.note, cast(l.created_at as char) createdAt, count(p.id) prospects, coalesce(sum(p.status = 'NEW'), 0) fresh, coalesce(sum(p.status = 'CONTACTED'), 0) contacted,
                               coalesce(sum(p.status in ('REPLIED', 'DEMO_BOOKED', 'DEMO_DONE')), 0) interested, coalesce(sum(p.status = 'UNSUBSCRIBED'), 0) unsubscribed
                        from outreach_list l left join prospect p on p.list_id = l.id group by l.id order by l.id desc""").query().listOfRows();
    }

    /** Rows read from the sheet in the browser. Each prospect is kept once, by e-mail address, and anyone who has asked not to be written to is left out. */
    @PostMapping("/import")
    @PreAuthorize("hasAuthority('PLT.PROSPECT.CREATE')")
    Map<String, Object> importRows(@Valid @RequestBody Import in) {
        requireOwner();
        RequestContext c = RequestContext.get();
        String listName = in.listName().trim();
        Long listId = jdbc.sql("select id from outreach_list where name = ?").param(listName).query(Long.class).optional().orElse(null);
        if (listId == null) {
            var key = new org.springframework.jdbc.support.GeneratedKeyHolder();
            jdbc.sql("insert into outreach_list (name, created_by, created_at) values (?, ?, utc_timestamp(6))").params(listName, c.actor()).update(key);
            listId = key.getKey().longValue();
        }
        int added = 0, duplicate = 0, noEmail = 0, suppressed = 0;
        Set<String> seen = new HashSet<>();
        for (Row r : in.rows()) {
            if (r.name() == null || r.name().isBlank()) {
                continue;
            }
            List<String> found = OutreachService.candidates(r.email());
            if (found.isEmpty()) {
                noEmail++;
                continue;
            }
            String chosen = null;
            boolean anyKnown = false, anySuppressed = false;
            for (String e : found) {
                if (outreach.suppressed(e)) {
                    anySuppressed = true;
                } else if (known(e, seen)) {
                    anyKnown = true;
                } else if (chosen == null) {
                    chosen = e;
                }
            }
            if (anyKnown) {
                // one of the company's addresses is already here: it is the same company, whichever address the sheet lists first
                duplicate++;
                found.forEach(seen::add);
                continue;
            }
            if (chosen == null) {
                if (anySuppressed) {
                    suppressed++;
                } else if (anyKnown) {
                    duplicate++;
                }
                continue;
            }
            final String pick = chosen;
            found.forEach(seen::add);
            String others = String.join(", ", found.stream().filter(e -> !e.equals(pick)).toList());
            try {
                jdbc.sql("insert into prospect (list_id, name, category, city, address, phone, website, email, other_emails, status, token, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEW', ?, utc_timestamp(6))")
                        .params(listId, r.name().trim(), blank(r.category()), blank(r.city()), blank(r.address()), blank(r.phone()), blank(r.website()), pick, others.isBlank() ? null : (others.length() > 1000 ? others.substring(0, 1000) : others),
                                UUID.randomUUID().toString().replace("-", "")).update();
                added++;
            } catch (DuplicateKeyException e) {
                duplicate++;
            }
        }
        logs.audit("IMPORT", "Prospect", listId, null, Map.of("list", listName, "added", added));
        return Map.of("listId", listId, "added", added, "duplicates", duplicate, "withoutEmail", noEmail, "unsubscribed", suppressed);
    }

    @GetMapping("/prospects")
    @PreAuthorize("hasAuthority('PLT.PROSPECT.VIEW')")
    PageResult<Map<String, Object>> prospects(@RequestParam Map<String, String> params) {
        requireOwner();
        Long list = params.get("listId") == null || params.get("listId").isBlank() ? null : Long.valueOf(params.get("listId"));
        String status = blank(params.get("status"));
        return Listing.inMemory(jdbc.sql("""
                        select p.id, p.name, p.category, p.city, p.phone, p.website, p.email, p.other_emails otherEmails, p.status, p.note, l.name list, cast(p.last_emailed_at as char) lastEmailed, cast(p.clicked_at as char) clicked
                        from prospect p join outreach_list l on l.id = p.list_id where (:list is null or p.list_id = :list) and (:status is null or p.status = :status) order by p.id desc limit 20000""")
                .param("list", list).param("status", status).query().listOfRows(), params, r -> r.get("name") + " " + r.get("email") + " " + r.get("category") + " " + r.get("city"));
    }

    @PutMapping("/prospects/{id}")
    @PreAuthorize("hasAuthority('PLT.PROSPECT.EDIT')")
    void edit(@PathVariable long id, @Valid @RequestBody Edit e) {
        requireOwner();
        Map<String, Object> p = jdbc.sql("select email, other_emails from prospect where id = ?").param(id).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        jdbc.sql("update prospect set status = coalesce(?, status), note = ? where id = ?").params(e.status(), blank(e.note()), id).update();
        if ("UNSUBSCRIBED".equals(e.status())) {
            suppress(String.valueOf(p.get("email")) + "," + (p.get("other_emails") == null ? "" : p.get("other_emails")), "OWNER");
            jdbc.sql("update outreach_message set status = 'FAILED', error = 'Unsubscribed' where prospect_id = ? and status = 'QUEUED'").param(id).update();
        }
    }

    private boolean known(String email, Set<String> seen) {
        return seen.contains(email) || jdbc.sql("select count(*) from prospect where email = ? or concat(', ', coalesce(other_emails, ''), ', ') like concat('%, ', ?, ', %')").params(email, email).query(Long.class).single() > 0;
    }

    private void suppress(String cell, String reason) {
        for (String e : OutreachService.candidates(cell)) {
            jdbc.sql("insert ignore into outreach_suppression (email, reason, at) values (?, ?, utc_timestamp(6))").params(e, reason).update();
        }
    }

    @DeleteMapping("/prospects/{id}")
    @PreAuthorize("hasAuthority('PLT.PROSPECT.DELETE')")
    void delete(@PathVariable long id) {
        requireOwner();
        jdbc.sql("delete from outreach_message where prospect_id = ? and status = 'QUEUED'").param(id).update();
        if (jdbc.sql("delete from prospect where id = ? and status not in ('UNSUBSCRIBED')").param(id).update() == 0) {
            throw ApiException.bad("A prospect who unsubscribed stays on the list so they are never written to again");
        }
    }

    // ---- campaigns

    @GetMapping("/campaigns")
    @PreAuthorize("hasAuthority('PLT.OUTREACH.VIEW')")
    List<Map<String, Object>> campaigns() {
        requireOwner();
        return jdbc.sql("""
                        select c.id, c.name, c.subject, c.status, c.total, c.sent, c.failed, c.last_error lastError, cast(c.created_at as char) createdAt, cast(c.started_at as char) startedAt, l.name list,
                               (select count(*) from outreach_message m where m.campaign_id = c.id and m.status = 'QUEUED') queued
                        from outreach_campaign c left join outreach_list l on l.id = c.list_id order by c.id desc""").query().listOfRows();
    }

    @GetMapping("/campaigns/{id}")
    @PreAuthorize("hasAuthority('PLT.OUTREACH.VIEW')")
    Map<String, Object> campaign(@PathVariable long id) {
        requireOwner();
        Map<String, Object> c = jdbc.sql("select id, name, subject, body, list_id listId, category_filter categoryFilter, city_filter cityFilter, from_name fromName, reply_to replyTo, status, total, sent, failed, last_error lastError from outreach_campaign where id = ?")
                .param(id).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        c = new LinkedHashMap<>(c);
        c.put("queued", jdbc.sql("select count(*) from outreach_message where campaign_id = ? and status = 'QUEUED'").param(id).query(Long.class).single());
        c.put("audience", audience(c.get("listId") == null ? null : ((Number) c.get("listId")).longValue(), (String) c.get("categoryFilter"), (String) c.get("cityFilter"), id));
        c.put("recent", jdbc.sql("select m.email, m.status, m.error, cast(m.sent_at as char) sentAt, p.name from outreach_message m join prospect p on p.id = m.prospect_id where m.campaign_id = ? and m.status <> 'QUEUED' order by m.id desc limit 25").param(id).query().listOfRows());
        return c;
    }

    /** Prospects who would receive it: new ones, with a good address, not asked to be left alone and not written to in the last 30 days. */
    private long audience(Long list, String category, String city, long campaign) {
        return jdbc.sql(audienceSql("count(*)")).param("list", list).param("category", blank(category)).param("city", blank(city)).param("campaign", campaign).query(Long.class).single();
    }

    private static String audienceSql(String select) {
        return "select " + select + " from prospect p where p.status = 'NEW' and (:list is null or p.list_id = :list) and (:category is null or p.category like concat('%', :category, '%')) and (:city is null or p.city like concat('%', :city, '%')) "
                + "and (p.last_emailed_at is null or p.last_emailed_at < utc_timestamp(6) - interval 30 day) and not exists (select 1 from outreach_suppression s where s.email = p.email) "
                + "and not exists (select 1 from outreach_message m where m.campaign_id = :campaign and m.prospect_id = p.id)";
    }

    @PostMapping("/audience")
    @PreAuthorize("hasAuthority('PLT.OUTREACH.VIEW')")
    Map<String, Object> audienceCount(@RequestBody Campaign c) {
        requireOwner();
        return Map.of("count", audience(c.listId(), c.categoryFilter(), c.cityFilter(), 0));
    }

    @PostMapping("/campaigns")
    @PreAuthorize("hasAuthority('PLT.OUTREACH.CREATE')")
    Map<String, Object> create(@Valid @RequestBody Campaign c) {
        requireOwner();
        var key = new org.springframework.jdbc.support.GeneratedKeyHolder();
        jdbc.sql("insert into outreach_campaign (name, subject, body, list_id, category_filter, city_filter, from_name, reply_to, status, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, utc_timestamp(6))")
                .params(c.name().trim(), c.subject().trim(), c.body(), c.listId(), blank(c.categoryFilter()), blank(c.cityFilter()), blank(c.fromName()), blank(c.replyTo()), RequestContext.get().actor()).update(key);
        return Map.of("id", key.getKey().longValue());
    }

    @PutMapping("/campaigns/{id}")
    @PreAuthorize("hasAuthority('PLT.OUTREACH.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody Campaign c) {
        requireOwner();
        if (jdbc.sql("update outreach_campaign set name = ?, subject = ?, body = ?, list_id = ?, category_filter = ?, city_filter = ?, from_name = ?, reply_to = ? where id = ? and status = 'DRAFT'")
                .params(c.name().trim(), c.subject().trim(), c.body(), c.listId(), blank(c.categoryFilter()), blank(c.cityFilter()), blank(c.fromName()), blank(c.replyTo()), id).update() == 0) {
            throw ApiException.bad("Only a campaign that has not started can be changed");
        }
    }

    /** A sample to the owner's own address, made from the first prospect on the list, so the owner sees exactly what will arrive. */
    @PostMapping("/campaigns/{id}/test")
    @PreAuthorize("hasAuthority('PLT.OUTREACH.EDIT')")
    Map<String, Object> test(@PathVariable long id, @Valid @RequestBody Test t) {
        requireOwner();
        Map<String, Object> c = jdbc.sql("select subject, body, from_name, reply_to, list_id from outreach_campaign where id = ?").param(id).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        Map<String, Object> sample = jdbc.sql("select name, category, city, token from prospect where (? is null or list_id = ?) order by id limit 1").params(c.get("list_id"), c.get("list_id")).query().listOfRows().stream().findFirst()
                .orElse(Map.of("name", "Sample Business", "category", "Restaurant", "city", "Harare", "token", "sample"));
        EmailProvider provider = outreach.provider();
        OutreachService.Rendered r = outreach.render("[Test] " + c.get("subject"), String.valueOf(c.get("body")), sample);
        String error = outreach.send(provider, (String) c.get("from_name"), (String) c.get("reply_to"), t.to().trim(), r);
        if (error != null) {
            throw ApiException.bad("The test could not be sent: " + error);
        }
        return Map.of("sentTo", t.to().trim(), "from", provider.getFromAddress());
    }

    @PostMapping("/campaigns/{id}/start")
    @PreAuthorize("hasAuthority('PLT.OUTREACH.EDIT')")
    Map<String, Object> start(@PathVariable long id) {
        requireOwner();
        outreach.provider();
        outreach.baseUrl();
        Map<String, Object> c = jdbc.sql("select list_id, category_filter, city_filter, status, body from outreach_campaign where id = ?").param(id).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        if (!"DRAFT".equals(c.get("status"))) {
            throw ApiException.bad("This campaign has already been started");
        }
        jdbc.sql("insert ignore into outreach_message (campaign_id, prospect_id, email, status) " + audienceSql(":campaign, p.id, p.email, 'QUEUED'"))
                .param("list", c.get("list_id")).param("category", c.get("category_filter")).param("city", c.get("city_filter")).param("campaign", id).update();
        long queued = jdbc.sql("select count(*) from outreach_message where campaign_id = ? and status = 'QUEUED'").param(id).query(Long.class).single();
        if (queued == 0) {
            throw ApiException.bad("No one is left to write to with these choices: everyone has been written to, has unsubscribed, or has no address");
        }
        jdbc.sql("update outreach_campaign set status = 'SENDING', total = ?, started_at = utc_timestamp(6), last_error = null where id = ?").params(queued, id).update();
        logs.audit("START", "OutreachCampaign", id, null, Map.of("recipients", queued));
        return Map.of("queued", queued);
    }

    @PostMapping("/campaigns/{id}/{action:pause|resume}")
    @PreAuthorize("hasAuthority('PLT.OUTREACH.EDIT')")
    void pauseOrResume(@PathVariable long id, @PathVariable String action) {
        requireOwner();
        String to = action.equals("pause") ? "PAUSED" : "SENDING", from = action.equals("pause") ? "SENDING" : "PAUSED";
        if (jdbc.sql("update outreach_campaign set status = ?, last_error = null where id = ? and status = ?").params(to, id, from).update() == 0) {
            throw ApiException.bad("That cannot be done in the campaign's present state");
        }
    }

    @DeleteMapping("/campaigns/{id}")
    @PreAuthorize("hasAuthority('PLT.OUTREACH.EDIT')")
    void deleteDraft(@PathVariable long id) {
        requireOwner();
        if (jdbc.sql("delete from outreach_campaign where id = ? and status = 'DRAFT'").param(id).update() == 0) {
            throw ApiException.bad("Only a campaign that has not started can be deleted");
        }
    }

    // ---- demos and when they can be booked

    @GetMapping("/demos")
    @PreAuthorize("hasAuthority('PLT.DEMO.VIEW')")
    List<Map<String, Object>> demos() {
        requireOwner();
        return jdbc.sql("select id, name, company, email, phone, cast(start_at as char) startAt, minutes, status, note, owner_note ownerNote, prospect_id prospectId, cast(created_at as char) createdAt from demo_booking order by start_at desc limit 500").query().listOfRows();
    }

    @PutMapping("/demos/{id}")
    @PreAuthorize("hasAuthority('PLT.DEMO.EDIT')")
    void editDemo(@PathVariable long id, @RequestBody Map<String, String> body) {
        requireOwner();
        String status = body.get("status");
        if (status != null && !List.of("BOOKED", "DONE", "CANCELLED", "NO_SHOW").contains(status)) {
            throw ApiException.bad("Choose booked, done, cancelled or no-show");
        }
        String note = body.get("ownerNote") == null || body.get("ownerNote").length() > 500 ? null : blank(body.get("ownerNote"));
        if (jdbc.sql("update demo_booking set status = coalesce(?, status), owner_note = coalesce(?, owner_note), slot_key = if(coalesce(?, status) = 'CANCELLED', null, start_at) where id = ?").params(status, note, status, id).update() == 0) {
            throw ApiException.notFound();
        }
        if ("DONE".equals(status)) {
            jdbc.sql("update prospect set status = 'DEMO_DONE' where id = (select prospect_id from demo_booking where id = ?) and status in ('DEMO_BOOKED', 'NEW', 'CONTACTED', 'REPLIED')").param(id).update();
        }
    }

    @GetMapping("/settings")
    @PreAuthorize("hasAuthority('PLT.DEMO.VIEW')")
    Map<String, Object> settings() {
        requireOwner();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("days", outreach.option("outreach.days", "1,2,3,4,5"));
        m.put("start", outreach.option("outreach.start", "09:00"));
        m.put("end", outreach.option("outreach.end", "16:00"));
        m.put("minutes", Integer.parseInt(outreach.option("outreach.minutes", "30")));
        m.put("notice", Integer.parseInt(outreach.option("outreach.notice", "12")));
        m.put("horizon", Integer.parseInt(outreach.option("outreach.horizon", "21")));
        m.put("daily", Integer.parseInt(outreach.option("outreach.daily", "100")));
        m.put("perRun", Integer.parseInt(outreach.option("outreach.perRun", "3")));
        m.put("meeting", outreach.option("outreach.meeting", ""));
        m.put("signature", outreach.option("outreach.signature", ""));
        EmailProvider p = outreach.provider0();
        m.put("sender", p == null ? null : p.getFromAddress());
        return m;
    }

    @PutMapping("/settings")
    @PreAuthorize("hasAuthority('PLT.DEMO.EDIT')")
    void save(@Valid @RequestBody Settings s) {
        requireOwner();
        if (LocalTime.parse(s.end()).isBefore(LocalTime.parse(s.start()).plusMinutes(s.minutes()))) {
            throw ApiException.bad("The last hour must leave room for at least one demo after the first");
        }
        outreach.setOption("outreach.days", s.days());
        outreach.setOption("outreach.start", s.start());
        outreach.setOption("outreach.end", s.end());
        outreach.setOption("outreach.minutes", String.valueOf(s.minutes()));
        outreach.setOption("outreach.notice", String.valueOf(s.notice()));
        outreach.setOption("outreach.horizon", String.valueOf(s.horizon()));
        outreach.setOption("outreach.daily", String.valueOf(s.daily()));
        outreach.setOption("outreach.perRun", String.valueOf(s.perRun()));
        outreach.setOption("outreach.meeting", s.meeting().trim());
        outreach.setOption("outreach.signature", s.signature().trim());
    }
}
