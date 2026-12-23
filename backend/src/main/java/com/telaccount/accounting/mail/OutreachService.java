package com.telaccount.accounting.mail;

import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The system owner's marketing e-mail: what a message says (the merge fields, a booking button, an unsubscribe line in every one) and how it is sent through the
 * platform's default e-mail provider, a few at a time so the sending address keeps a good name.
 */
@Service
class OutreachService {
    static final ZoneId HARARE = ZoneId.of("Africa/Harare");
    private static final Pattern URL = Pattern.compile("(https?://[^\\s<]+)");
    private static final Pattern EMAIL = Pattern.compile("^[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)*\\.[A-Za-z]{2,24}$");
    private static final List<String> PREFERRED = List.of("info", "sales", "contact", "hello", "enquiries", "enquiry", "admin", "office", "reception", "support", "marketing", "accounts");

    record Rendered(String subject, String text, String html) {
    }

    private final JdbcClient jdbc;
    private final PlatformMailer mailer;
    private final String publicUrl;

    OutreachService(JdbcClient jdbc, PlatformMailer mailer, @Value("${app.public-url:}") String publicUrl) {
        this.jdbc = jdbc;
        this.mailer = mailer;
        this.publicUrl = publicUrl == null ? "" : publicUrl.replaceAll("/+$", "");
    }

    String option(String key, String fallback) {
        return jdbc.sql("select option_value from platform_option where option_key = ?").param(key).query(String.class).optional().orElse(fallback);
    }

    void setOption(String key, String value) {
        jdbc.sql("replace into platform_option (option_key, option_value) values (?, ?)").params(key, value).update();
    }

    String baseUrl() {
        if (publicUrl.isBlank()) {
            throw ApiException.bad("The server has no public address (APP_PUBLIC_URL), so the booking and unsubscribe links cannot be made");
        }
        return publicUrl;
    }

    static boolean validEmail(String e) {
        return e != null && EMAIL.matcher(e).matches() && !e.matches("(?i).*\\.(png|jpe?g|gif|webp|svg|css|js)$") && !e.matches("(?i).*(sentry|wixpress|example\\.com|domain\\.com|yourdomain|email\\.com$).*");
    }

    /** A cell may hold several addresses; the one most likely to reach a person who decides is kept, and the others are remembered. */
    static List<String> candidates(String cell) {
        if (cell == null) {
            return List.of();
        }
        LinkedHashSet<String> found = new LinkedHashSet<>();
        for (String part : cell.split("[,;\\s]+")) {
            String e = part.trim().toLowerCase(Locale.ROOT).replaceAll("^[<'\"]+|[>'\".]+$", "");
            if (validEmail(e)) {
                found.add(e);
            }
        }
        List<String> list = new ArrayList<>(found);
        list.sort(Comparator.comparingInt(e -> {
            int i = PREFERRED.indexOf(e.substring(0, e.indexOf('@')));
            return i < 0 ? 100 : i;
        }));
        return list;
    }

    boolean suppressed(String email) {
        return jdbc.sql("select count(*) from outreach_suppression where email = ?").param(email.toLowerCase(Locale.ROOT)).query(Long.class).single() > 0;
    }

    static String esc(String s) {
        return s == null ? "" : s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }

    private static String firstCategory(String c) {
        return c == null || c.isBlank() ? "business" : c.split(",")[0].trim().toLowerCase(Locale.ROOT);
    }

    /** Fills the merge fields: {{name}}, {{category}}, {{city}}, {{booking_link}}, {{booking_button}} and {{unsubscribe_link}}. */
    Rendered render(String subject, String body, Map<String, Object> p) {
        String base = baseUrl(), token = String.valueOf(p.get("token"));
        String booking = base + "/book/" + token, unsub = base + "/unsubscribe/" + token;
        Map<String, String> v = new LinkedHashMap<>();
        v.put("name", String.valueOf(p.get("name")));
        v.put("category", firstCategory((String) p.get("category")));
        v.put("city", p.get("city") == null || String.valueOf(p.get("city")).isBlank() ? "your area" : String.valueOf(p.get("city")));
        v.put("booking_link", booking);
        v.put("unsubscribe_link", unsub);
        String signature = option("outreach.signature", "DaraERP");
        StringBuilder text = new StringBuilder(), html = new StringBuilder();
        for (String block : body.replace("\r", "").split("\n\\s*\n")) {
            String b = block.strip();
            if (b.isEmpty()) {
                continue;
            }
            if (b.equals("{{booking_button}}")) {
                text.append("Book a 30-minute demo: ").append(booking).append("\n\n");
                html.append("<p style=\"margin:22px 0\"><a href=\"").append(esc(booking)).append("\" style=\"background:#0f3d8a;color:#ffffff;text-decoration:none;padding:13px 24px;border-radius:8px;font-weight:600;display:inline-block\">Book a free demo</a></p>");
                continue;
            }
            String t = b.replace("{{booking_button}}", booking);
            String h = esc(t);
            for (Map.Entry<String, String> e : v.entrySet()) {
                t = t.replace("{{" + e.getKey() + "}}", e.getValue());
                h = h.replace("{{" + e.getKey() + "}}", esc(e.getValue()));
            }
            text.append(t).append("\n\n");
            html.append("<p style=\"margin:0 0 14px\">").append(URL.matcher(h.replace("\n", "<br>")).replaceAll(m -> Matcher.quoteReplacement("<a href=\"" + m.group(1) + "\" style=\"color:#0f3d8a\">" + m.group(1) + "</a>"))).append("</p>");
        }
        String reason = "You are receiving this because the email address of " + v.get("name") + " is published as a business contact. If this is not for you, or you do not want more messages, unsubscribe here: ";
        text.append("--\n").append(signature).append("\n\n").append(reason).append(unsub).append("\n");
        html.append("<hr style=\"border:0;border-top:1px solid #dde3ee;margin:22px 0\"><p style=\"margin:0 0 8px;color:#41506b\">").append(esc(signature)).append("</p>")
                .append("<p style=\"margin:0;color:#6b7a93;font-size:12px\">").append(esc(reason)).append("<a href=\"").append(esc(unsub)).append("\" style=\"color:#6b7a93\">Unsubscribe</a></p>");
        String page = "<!doctype html><html><body style=\"margin:0;background:#f3f5f9\"><div style=\"max-width:600px;margin:0 auto;padding:24px 16px;font:15px/1.55 Arial,Helvetica,sans-serif;color:#1a2740\"><div style=\"background:#ffffff;border-radius:10px;padding:26px\">"
                + html + "</div></div></body></html>";
        String subj = subject;
        for (Map.Entry<String, String> e : v.entrySet()) {
            subj = subj.replace("{{" + e.getKey() + "}}", e.getValue());
        }
        return new Rendered(subj.replaceAll("[\\r\\n]", " "), text.toString(), page);
    }

    EmailProvider provider0() {
        return mailer.defaultProvider().orElse(null);
    }

    EmailProvider provider() {
        return mailer.defaultProvider().orElseThrow(() -> ApiException.bad("Set up an email provider first (Platform > Email Providers), with info@daraerp.co.zw as the sender, and make it the default"));
    }

    /** Sends one rendered message. Returns null when it went, or the reason it did not. */
    String send(EmailProvider provider, String fromName, String replyTo, String to, Rendered r) {
        try {
            mailer.send(provider, fromName == null || fromName.isBlank() ? null : fromName, replyTo == null || replyTo.isBlank() ? null : replyTo, to, r.subject(), r.text(), r.html());
            return null;
        } catch (RuntimeException e) {
            String m = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
            return m.length() > 290 ? m.substring(0, 290) : m;
        }
    }

    /** Plain mail to a person, from the same sender (a booking confirmation, a note to the owner). */
    String sendPlain(String to, String subject, String text) {
        try {
            EmailProvider p = provider();
            mailer.send(p, null, null, to, subject, text, "<div style=\"font:15px/1.55 Arial,sans-serif;color:#1a2740\">" + esc(text).replace("\n", "<br>") + "</div>");
            return null;
        } catch (RuntimeException e) {
            return e.getMessage();
        }
    }

    /** Start of today in Harare, as the UTC time the messages are stamped with. */
    static java.time.LocalDateTime startOfToday() {
        return ZonedDateTime.now(HARARE).toLocalDate().atStartOfDay(HARARE).withZoneSameInstant(ZoneOffset.UTC).toLocalDateTime();
    }

    static LocalDate today() {
        return LocalDate.now(HARARE);
    }
}
