package com.telaccount.accounting.mail;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;

/** What a prospect does from the e-mail, without an account: book a demo, or ask not to be written to again. */
@RestController
@RequestMapping("/api/public/outreach")
@Transactional
class PublicOutreachController {
    record Book(@Size(max = 32) String token, @NotBlank @Size(max = 150) String name, @Size(max = 190) String company, @NotBlank @Email @Size(max = 190) String email, @Size(max = 60) String phone,
                @NotBlank String startAt, @Size(max = 500) String note) {
    }

    record Unsubscribe(@NotBlank @Size(max = 32) String token) {
    }

    private final JdbcClient jdbc;
    private final OutreachService outreach;

    PublicOutreachController(JdbcClient jdbc, OutreachService outreach) {
        this.jdbc = jdbc;
        this.outreach = outreach;
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private void limit(String kind, int perHour) {
        String ip = RequestContext.get().client().ip();
        if (jdbc.sql("select count(*) from throttle_event where kind = ? and ip_address = ? and created_at > utc_timestamp(6) - interval 60 minute").params(kind, ip).query(Long.class).single() >= perHour) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many requests from this computer. Try again later");
        }
        jdbc.sql("insert into throttle_event (kind, ip_address, created_at) values (?, ?, utc_timestamp(6))").params(kind, ip).update();
    }

    /** Who the link was made for, so the booking form can be filled in. Opening it counts as interest. */
    @GetMapping("/info")
    Map<String, Object> info(@RequestParam(required = false) String t) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("minutes", Integer.parseInt(outreach.option("outreach.minutes", "30")));
        out.put("meeting", outreach.option("outreach.meeting", ""));
        out.put("product", outreach.option("outreach.signature", "DaraERP"));
        if (t != null && t.matches("[0-9a-f]{32}")) {
            jdbc.sql("select name, email, status from prospect where token = ?").param(t).query().listOfRows().stream().findFirst().ifPresent(p -> {
                out.put("name", p.get("name"));
                out.put("email", p.get("email"));
                out.put("unsubscribed", "UNSUBSCRIBED".equals(p.get("status")));
                jdbc.sql("update prospect set clicked_at = coalesce(clicked_at, utc_timestamp(6)) where token = ?").param(t).update();
            });
        }
        return out;
    }

    private SortedMap<LocalDate, List<LocalTime>> available() {
        Set<Integer> days = new HashSet<>();
        for (String d : outreach.option("outreach.days", "1,2,3,4,5").split(",")) {
            days.add(Integer.parseInt(d.trim()));
        }
        LocalTime start = LocalTime.parse(outreach.option("outreach.start", "09:00")), end = LocalTime.parse(outreach.option("outreach.end", "16:00"));
        int minutes = Integer.parseInt(outreach.option("outreach.minutes", "30")), notice = Integer.parseInt(outreach.option("outreach.notice", "12")), horizon = Integer.parseInt(outreach.option("outreach.horizon", "21"));
        LocalDateTime earliest = LocalDateTime.now(OutreachService.HARARE).plusHours(notice);
        Set<LocalDateTime> taken = new HashSet<>(jdbc.sql("select start_at from demo_booking where slot_key is not null and start_at >= ?").param(earliest.minusDays(1)).query(LocalDateTime.class).list());
        SortedMap<LocalDate, List<LocalTime>> out = new TreeMap<>();
        for (int i = 0; i <= horizon; i++) {
            LocalDate d = LocalDate.now(OutreachService.HARARE).plusDays(i);
            if (!days.contains(d.getDayOfWeek().getValue())) {
                continue;
            }
            for (LocalTime t = start; !t.plusMinutes(minutes).isAfter(end); t = t.plusMinutes(minutes)) {
                LocalDateTime at = LocalDateTime.of(d, t);
                if (at.isAfter(earliest) && !taken.contains(at)) {
                    out.computeIfAbsent(d, x -> new ArrayList<>()).add(t);
                }
            }
        }
        return out;
    }

    @GetMapping("/slots")
    List<Map<String, Object>> slots() {
        List<Map<String, Object>> out = new ArrayList<>();
        DateTimeFormatter label = DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.ENGLISH);
        available().forEach((d, times) -> out.add(Map.of("date", d.toString(), "label", d.format(label), "times", times.stream().map(LocalTime::toString).toList())));
        return out;
    }

    @PostMapping("/book")
    Map<String, Object> book(@Valid @RequestBody Book b) {
        limit("DEMO", 8);
        LocalDateTime at;
        try {
            at = LocalDateTime.parse(b.startAt());
        } catch (RuntimeException e) {
            throw ApiException.bad("Choose a time from the list");
        }
        if (!available().getOrDefault(at.toLocalDate(), List.of()).contains(at.toLocalTime())) {
            throw ApiException.bad("That time is no longer free: choose another");
        }
        String email = b.email().trim().toLowerCase(Locale.ROOT);
        if (jdbc.sql("select count(*) from demo_booking where email = ? and status = 'BOOKED' and start_at > ?").params(email, LocalDateTime.now(OutreachService.HARARE)).query(Long.class).single() >= 2) {
            throw ApiException.bad("You already have two demos booked. Reply to our email to change them");
        }
        Long prospect = null;
        if (b.token() != null && b.token().matches("[0-9a-f]{32}")) {
            prospect = jdbc.sql("select id from prospect where token = ?").param(b.token()).query(Long.class).optional().orElse(null);
        }
        if (prospect == null) {
            prospect = jdbc.sql("select id from prospect where email = ? limit 1").param(email).query(Long.class).optional().orElse(null);
        }
        int minutes = Integer.parseInt(outreach.option("outreach.minutes", "30"));
        try {
            jdbc.sql("insert into demo_booking (prospect_id, name, company, email, phone, start_at, minutes, status, note, slot_key, created_at) values (?, ?, ?, ?, ?, ?, ?, 'BOOKED', ?, ?, utc_timestamp(6))")
                    .params(prospect, b.name().trim(), blank(b.company()), email, blank(b.phone()), at, minutes, blank(b.note()), at).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That time has just been taken: choose another");
        }
        if (prospect != null) {
            jdbc.sql("update prospect set status = 'DEMO_BOOKED' where id = ? and status not in ('UNSUBSCRIBED')").param(prospect).update();
        }
        String when = at.format(DateTimeFormatter.ofPattern("EEEE d MMMM yyyy 'at' HH:mm", Locale.ENGLISH)) + " (Harare time), " + minutes + " minutes";
        String meeting = outreach.option("outreach.meeting", "");
        boolean sent = outreach.sendPlain(email, "Your demo is booked: " + when,
                "Hello " + b.name().trim() + ",\n\nYour demo is booked for " + when + ".\n\n" + (meeting.isBlank() ? "" : "How to join: " + meeting + "\n\n")
                        + "We will show you the parts that fit your business and answer your questions. If this time no longer suits you, just reply to this email.\n\n" + outreach.option("outreach.signature", "DaraERP")) == null;
        EmailProvider owner = outreach.provider0();
        if (owner != null) {
            outreach.sendPlain(owner.getFromAddress(), "New demo booked: " + b.name().trim() + (blank(b.company()) == null ? "" : ", " + b.company().trim()),
                    b.name().trim() + " (" + email + (blank(b.phone()) == null ? "" : ", " + b.phone().trim()) + ") booked a demo for " + when + ".\n" + (blank(b.note()) == null ? "" : "Note: " + b.note().trim() + "\n"));
        }
        return Map.of("when", when, "emailed", sent);
    }

    @PostMapping("/unsubscribe")
    Map<String, Object> unsubscribe(@Valid @RequestBody Unsubscribe u) {
        limit("UNSUB", 30);
        Map<String, Object> p = jdbc.sql("select id, name, email, other_emails from prospect where token = ?").param(u.token()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        for (String e : OutreachService.candidates(p.get("email") + "," + (p.get("other_emails") == null ? "" : p.get("other_emails")))) {
            jdbc.sql("insert ignore into outreach_suppression (email, reason, at) values (?, 'UNSUBSCRIBED', utc_timestamp(6))").param(e).update();
        }
        jdbc.sql("update prospect set status = 'UNSUBSCRIBED' where id = ?").param(p.get("id")).update();
        jdbc.sql("update outreach_message set status = 'FAILED', error = 'Unsubscribed' where prospect_id = ? and status = 'QUEUED'").param(p.get("id")).update();
        return Map.of("name", p.get("name"));
    }
}
