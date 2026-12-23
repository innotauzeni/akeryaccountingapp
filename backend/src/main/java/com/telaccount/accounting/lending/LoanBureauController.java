package com.telaccount.accounting.lending;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.LocalDate;
import java.util.*;

/**
 * Finding out what a person owes other lenders before lending to them. A credit bureau (FCB, XDS, Ndasenda and so on) is either asked over its web service, where the
 * lender holds an agreement and the address and keys, or consulted on its own portal and the answer recorded by the officer. Either way the answer is kept against the
 * client, and a product can refuse to go forward without a recent one that shows no other loans.
 */
@RestController
@RequestMapping("/api/lending")
@Transactional
class LoanBureauController {
    private static final int FRESH_DAYS = 30;
    private static final java.util.regex.Pattern BAD_STATUS = java.util.regex.Pattern.compile("(?i)default|bad|written|judg|blacklist|delinquen|fraud");
    private static final List<String> FIELDS = List.of("activeLoans", "outstanding", "arrears", "worstStatus", "score", "summary", "reference");

    record Bureau(@NotBlank @Size(max = 80) String name, @NotBlank @Pattern(regexp = "MANUAL|HTTP") String kind, @Size(max = 300) String url, @Pattern(regexp = "GET|POST") String httpMethod,
                  @Size(max = 60) String authHeader, @Size(max = 300) String authValue, @Size(max = 1500) String bodyTemplate, @Size(max = 1500) String mapJson, Boolean active) {
    }

    record Check(@NotNull Long bureauId, @PositiveOrZero Integer activeLoans, @PositiveOrZero BigDecimal outstanding, @PositiveOrZero BigDecimal arrears, @Size(max = 60) String worstStatus,
                 @PositiveOrZero Integer score, @Size(max = 1000) String summary, @Size(max = 80) String reference, LocalDate checkedOn) {
    }

    record Run(@NotNull Long bureauId) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final ObjectMapper json;
    private final String secretKey;
    private final boolean allowPrivate;

    LoanBureauController(JdbcClient jdbc, LogService logs, ObjectMapper json, @Value("${app.secret-key:}") String secretKey, @Value("${app.webhooks.allow-private-hosts:false}") boolean allowPrivate) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.json = json;
        this.secretKey = secretKey;
        this.allowPrivate = allowPrivate;
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    // ---- the bureaus a lender uses

    static void seedBureaus(JdbcClient jdbc) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from loan_bureau where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(Long.class).single() > 0) {
            return;
        }
        int order = 10;
        for (String name : List.of("FCB", "XDS", "Ndasenda", "Other bureau or lender")) {
            jdbc.sql("insert ignore into loan_bureau (tenant_id, company_id, name, kind, sort_order, active) values (?, ?, ?, 'MANUAL', ?, true)").params(c.tenantId(), c.companyId(), name, order).update();
            order += 10;
        }
    }

    @GetMapping("/bureaus")
    @PreAuthorize("hasAnyAuthority('LON.BUREAU.VIEW','LON.CLIENT.VIEW')")
    PageResult<Map<String, Object>> bureaus(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        seedBureaus(jdbc);
        return Listing.inMemory(jdbc.sql("select id, name, kind, url, http_method httpMethod, auth_header authHeader, auth_cipher is not null hasKey, body_template bodyTemplate, map_json mapJson, active from loan_bureau where company_id = ? and tenant_id = ? order by sort_order, name")
                .params(c.companyId(), c.tenantId()).query().listOfRows().stream().peek(r -> r.put("hasKey", r.get("hasKey") instanceof Number n ? n.intValue() != 0 : r.get("hasKey"))).toList(), params, r -> String.valueOf(r.get("name")));
    }

    @GetMapping("/bureaus/options")
    @PreAuthorize("hasAnyAuthority('LON.BUREAU.VIEW','LON.CLIENT.VIEW')")
    List<Map<String, Object>> options() {
        RequestContext c = RequestContext.get();
        seedBureaus(jdbc);
        return jdbc.sql("select id, name, kind from loan_bureau where company_id = ? and tenant_id = ? and active order by sort_order, name").params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    private String encrypt(String value) {
        if (secretKey.length() < 24) {
            throw ApiException.bad("The server has no APP_SECRET_KEY, so the bureau's key cannot be stored");
        }
        byte[] salt = new byte[8];
        new SecureRandom().nextBytes(salt);
        String hex = HexFormat.of().formatHex(salt);
        return hex + ":" + Encryptors.delux(secretKey, hex).encrypt(value);
    }

    private String decrypt(String cipher) {
        String[] parts = cipher.split(":", 2);
        return Encryptors.delux(secretKey, parts[0]).decrypt(parts[1]);
    }

    private void validate(Bureau b) {
        if ("HTTP".equals(b.kind())) {
            if (blank(b.url()) == null) {
                throw ApiException.bad("Give the address of the bureau's web service");
            }
            requireAllowed(b.url().replace("{nationalId}", "x"));
            if (blank(b.mapJson()) != null) {
                try {
                    json.readValue(b.mapJson(), Map.class);
                } catch (RuntimeException e) {
                    throw ApiException.bad("Where to find each answer must be a JSON object such as {\"activeLoans\": \"/data/activeLoans\"}");
                }
            }
        }
    }

    @PostMapping("/bureaus")
    @PreAuthorize("hasAuthority('LON.BUREAU.CREATE')")
    void addBureau(@Valid @RequestBody Bureau b) {
        RequestContext c = RequestContext.get();
        seedBureaus(jdbc);
        validate(b);
        try {
            jdbc.sql("insert into loan_bureau (tenant_id, company_id, name, kind, url, http_method, auth_header, auth_cipher, body_template, map_json, sort_order, active) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 500, ?)")
                    .params(c.tenantId(), c.companyId(), b.name().trim(), b.kind(), blank(b.url()), b.httpMethod() == null ? "POST" : b.httpMethod(), blank(b.authHeader()), blank(b.authValue()) == null ? null : encrypt(b.authValue().trim()),
                            blank(b.bodyTemplate()), blank(b.mapJson()), !Boolean.FALSE.equals(b.active())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a bureau with that name");
        }
        logs.audit("CREATE", "LoanBureau", b.name(), null, Map.of("name", b.name(), "kind", b.kind()));
    }

    @PutMapping("/bureaus/{id}")
    @PreAuthorize("hasAuthority('LON.BUREAU.EDIT')")
    void editBureau(@PathVariable long id, @Valid @RequestBody Bureau b) {
        RequestContext c = RequestContext.get();
        validate(b);
        try {
            if (jdbc.sql("update loan_bureau set name = ?, kind = ?, url = ?, http_method = ?, auth_header = ?, auth_cipher = coalesce(?, auth_cipher), body_template = ?, map_json = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                    .params(b.name().trim(), b.kind(), blank(b.url()), b.httpMethod() == null ? "POST" : b.httpMethod(), blank(b.authHeader()), blank(b.authValue()) == null ? null : encrypt(b.authValue().trim()), blank(b.bodyTemplate()),
                            blank(b.mapJson()), !Boolean.FALSE.equals(b.active()), id, c.companyId(), c.tenantId()).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a bureau with that name");
        }
        logs.audit("UPDATE", "LoanBureau", id, null, Map.of("name", b.name()));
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
            throw ApiException.bad("The bureau's address must start with https://");
        }
        try {
            for (InetAddress a : InetAddress.getAllByName(uri.getHost())) {
                boolean internal = a.isLoopbackAddress() || a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isAnyLocalAddress() || a.isMulticastAddress();
                if (!allowPrivate && internal) {
                    throw ApiException.bad("That address is not allowed");
                }
            }
        } catch (UnknownHostException e) {
            throw ApiException.bad("The bureau's address cannot be found");
        }
    }

    // ---- what is already known about a national ID, from the lender's own books

    @GetMapping("/id-check")
    @PreAuthorize("hasAuthority('LON.CLIENT.VIEW')")
    Map<String, Object> idCheck(@RequestParam String nationalId, @RequestParam(required = false) Long clientId) {
        RequestContext c = RequestContext.get();
        String id = nationalId.replaceAll("\\s+", "").toUpperCase(Locale.ROOT);
        if (id.length() < 5) {
            throw ApiException.bad("Type the whole national ID");
        }
        String same = "upper(replace(%s, ' ', '')) = ?";
        List<Map<String, Object>> clients = jdbc.sql("select id, full_name name, status, code from loan_client where company_id = ? and tenant_id = ? and " + same.formatted("national_id") + " and (? is null or id <> ?)")
                .params(c.companyId(), c.tenantId(), id, clientId, clientId).query().listOfRows();
        List<Map<String, Object>> loans = jdbc.sql("""
                        select a.id, a.number, a.status, a.amount, a.currency_code currency, a.base_outstanding outstanding, k.full_name client, b.name branch,
                          (select coalesce(sum(s.principal + s.interest - s.principal_paid - s.interest_paid - s.interest_waived), 0) from loan_schedule s where s.application_id = a.id and s.due_date < curdate()
                              and s.principal + s.interest > s.principal_paid + s.interest_paid + s.interest_waived) arrears
                        from loan_application a join loan_client k on k.id = a.client_id left join branch b on b.id = a.branch_id
                        where a.company_id = ? and a.tenant_id = ? and a.status in ('PENDING', 'SUBMITTED', 'APPROVED', 'DISBURSED') and """ + " " + same.formatted("k.national_id") + " and (? is null or k.id <> ?) order by a.id desc")
                .params(c.companyId(), c.tenantId(), id, clientId, clientId).query().listOfRows();
        List<Map<String, Object>> guaranteed = jdbc.sql("""
                        select a.number, a.status, a.amount, a.currency_code currency, k.full_name borrower from loan_guarantor g join loan_client k on k.id = g.client_id join loan_application a on a.client_id = k.id
                        where k.company_id = ? and k.tenant_id = ? and a.status in ('APPROVED', 'DISBURSED') and """ + " " + same.formatted("g.national_id") + " order by a.id desc")
                .params(c.companyId(), c.tenantId(), id).query().listOfRows();
        List<Map<String, Object>> checks = jdbc.sql("select cast(checked_on as char) checkedOn, bureau_name bureau, active_loans activeLoans, arrears, worst_status worstStatus, summary from loan_bureau_check where company_id = ? and tenant_id = ? and "
                + same.formatted("national_id") + " order by checked_on desc, id desc limit 5").params(c.companyId(), c.tenantId(), id).query().listOfRows();
        List<Map<String, Object>> notes = new ArrayList<>();
        for (Map<String, Object> k : clients) {
            notes.add(Map.of("level", "WARN", "text", "Already registered here as " + k.get("name") + " (" + k.get("code") + "), status " + k.get("status")));
            if ("BLOCKED".equals(k.get("status")) || "REJECTED".equals(k.get("status"))) {
                notes.add(Map.of("level", "BLOCK", "text", "This person is " + String.valueOf(k.get("status")).toLowerCase(Locale.ROOT) + " in your own records"));
            }
        }
        for (Map<String, Object> l : loans) {
            boolean running = "DISBURSED".equals(l.get("status"));
            notes.add(Map.of("level", running ? "BLOCK" : "WARN", "text", (running ? "Has a running loan " : "Has an open application ") + l.get("number") + " (" + l.get("currency") + " " + ((BigDecimal) l.get("amount")).setScale(2, RoundingMode.HALF_UP)
                    + ") at " + l.get("branch") + (running && ((BigDecimal) l.get("arrears")).signum() > 0 ? ", in arrears of " + ((BigDecimal) l.get("arrears")).setScale(2, RoundingMode.HALF_UP) : "")));
        }
        for (Map<String, Object> g : guaranteed) {
            notes.add(Map.of("level", "WARN", "text", "Stands as guarantor on " + g.get("number") + " for " + g.get("borrower")));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("nationalId", id);
        out.put("clients", clients);
        out.put("loans", loans);
        out.put("guarantor", guaranteed);
        out.put("bureauChecks", checks);
        out.put("notes", notes);
        out.put("clear", notes.stream().noneMatch(n -> "BLOCK".equals(n.get("level"))));
        out.put("bureauAdvice", checks.isEmpty() ? "No credit bureau check has been recorded for this ID yet." : "Last bureau check: " + checks.getFirst().get("bureau") + " on " + checks.getFirst().get("checkedOn") + ".");
        return out;
    }

    // ---- a client's bureau checks

    @GetMapping("/clients/{id}/bureau-checks")
    @PreAuthorize("hasAuthority('LON.CLIENT.VIEW')")
    List<Map<String, Object>> checks(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id, bureau_name bureau, source, cast(checked_on as char) checkedOn, checked_by checkedBy, active_loans activeLoans, outstanding, arrears, worst_status worstStatus, score, summary, reference "
                + "from loan_bureau_check where client_id = ? and company_id = ? and tenant_id = ? order by checked_on desc, id desc").params(id, c.companyId(), c.tenantId()).query().listOfRows();
    }

    private Map<String, Object> client(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id, full_name, national_id from loan_client where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private long save(Map<String, Object> client, String bureauName, Long bureauId, String source, Check x, String raw) {
        RequestContext c = RequestContext.get();
        var key = new org.springframework.jdbc.support.GeneratedKeyHolder();
        jdbc.sql("insert into loan_bureau_check (tenant_id, company_id, client_id, bureau_id, bureau_name, national_id, source, checked_on, checked_by, active_loans, outstanding, arrears, worst_status, score, summary, reference, raw_response, created_at) "
                + "values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(c.tenantId(), c.companyId(), client.get("id"), bureauId, bureauName, String.valueOf(client.get("national_id")), source, x.checkedOn() == null ? LocalDate.now() : x.checkedOn(), c.actor(),
                        x.activeLoans() == null ? 0 : x.activeLoans(), x.outstanding() == null ? BigDecimal.ZERO : x.outstanding(), x.arrears() == null ? BigDecimal.ZERO : x.arrears(), blank(x.worstStatus()), x.score(), blank(x.summary()),
                        blank(x.reference()), raw).update(key);
        logs.audit("BUREAU_CHECK", "LoanClient", client.get("id"), null, Map.of("bureau", bureauName, "activeLoans", x.activeLoans() == null ? 0 : x.activeLoans()));
        return key.getKey().longValue();
    }

    /** The officer looked the person up on the bureau's own portal, and records what it said. */
    @PostMapping("/clients/{id}/bureau-checks")
    @PreAuthorize("hasAuthority('LON.CLIENT.EDIT')")
    Map<String, Object> record(@PathVariable long id, @Valid @RequestBody Check x) {
        RequestContext c = RequestContext.get();
        Map<String, Object> client = client(id);
        if (client.get("national_id") == null || String.valueOf(client.get("national_id")).isBlank()) {
            throw ApiException.bad("Record the client's national ID first: the bureau is asked by ID");
        }
        Map<String, Object> bureau = jdbc.sql("select id, name from loan_bureau where id = ? and company_id = ? and tenant_id = ? and active").params(x.bureauId(), c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst()
                .orElseThrow(() -> ApiException.bad("Choose one of your credit bureaus"));
        if (x.checkedOn() != null && x.checkedOn().isAfter(LocalDate.now())) {
            throw ApiException.bad("The date of the check cannot be in the future");
        }
        save(client, String.valueOf(bureau.get("name")), ((Number) bureau.get("id")).longValue(), "MANUAL", x, null);
        return Map.of("checks", checks(id));
    }

    /** The bureau is asked over its web service: the client's ID goes in, and what it says is read with the lender's own map of the answer. */
    @PostMapping("/clients/{id}/bureau-checks/run")
    @PreAuthorize("hasAuthority('LON.CLIENT.EDIT')")
    Map<String, Object> run(@PathVariable long id, @Valid @RequestBody Run r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> client = client(id);
        if (client.get("national_id") == null || String.valueOf(client.get("national_id")).isBlank()) {
            throw ApiException.bad("Record the client's national ID first: the bureau is asked by ID");
        }
        Map<String, Object> b = jdbc.sql("select * from loan_bureau where id = ? and company_id = ? and tenant_id = ? and active").params(r.bureauId(), c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst()
                .orElseThrow(() -> ApiException.bad("Choose one of your credit bureaus"));
        if (!"HTTP".equals(b.get("kind"))) {
            throw ApiException.bad("This bureau is consulted on its own portal: record what it said instead");
        }
        String url = String.valueOf(b.get("url"));
        requireAllowed(url.replace("{nationalId}", "x"));
        String nationalId = String.valueOf(client.get("national_id")).trim();
        String template = b.get("body_template") == null ? "{\"nationalId\": \"{{nationalId}}\"}" : String.valueOf(b.get("body_template"));
        String body = template.replace("{{nationalId}}", jsonText(nationalId)).replace("{{fullName}}", jsonText(String.valueOf(client.get("full_name"))));
        String method = String.valueOf(b.get("http_method"));
        String target = "GET".equals(method) ? url.replace("{nationalId}", java.net.URLEncoder.encode(nationalId, java.nio.charset.StandardCharsets.UTF_8)) : url;
        HttpRequest.Builder req = HttpRequest.newBuilder(URI.create(target)).timeout(Duration.ofSeconds(25)).header("Accept", "application/json");
        if (b.get("auth_header") != null && b.get("auth_cipher") != null) {
            req.header(String.valueOf(b.get("auth_header")), decrypt(String.valueOf(b.get("auth_cipher"))));
        }
        if ("GET".equals(method)) {
            req.GET();
        } else {
            req.header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body));
        }
        String text;
        try {
            HttpResponse<String> res = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build().send(req.build(), HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() >= 400) {
                throw ApiException.bad("The bureau answered " + res.statusCode() + ": check the address and the key");
            }
            text = res.body();
        } catch (java.io.IOException | InterruptedException e) {
            if (e instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            throw ApiException.bad("The bureau could not be reached: " + e.getMessage());
        }
        Object parsed;
        try {
            parsed = json.readValue(text, Object.class);
        } catch (RuntimeException e) {
            throw ApiException.bad("The bureau's answer could not be read");
        }
        @SuppressWarnings("unchecked")
        Map<String, String> map = b.get("map_json") == null ? Map.of() : json.readValue(String.valueOf(b.get("map_json")), Map.class);
        Check x = new Check(r.bureauId(), toInt(pick(parsed, map.get("activeLoans"))), toMoney(pick(parsed, map.get("outstanding"))), toMoney(pick(parsed, map.get("arrears"))),
                text(pick(parsed, map.get("worstStatus"))), toInt(pick(parsed, map.get("score"))), text(pick(parsed, map.get("summary"))), text(pick(parsed, map.get("reference"))), LocalDate.now());
        save(client, String.valueOf(b.get("name")), r.bureauId(), "HTTP", x, text.length() > 60000 ? text.substring(0, 60000) : text);
        return Map.of("checks", checks(id));
    }

    private static String jsonText(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"").replaceAll("[\\r\\n\\t]", " ");
    }

    /** Follows a JSON pointer such as /data/loans/0/count through the parsed answer. */
    @SuppressWarnings("unchecked")
    static Object pick(Object root, String pointer) {
        if (pointer == null || pointer.isBlank()) {
            return null;
        }
        Object node = root;
        for (String part : pointer.replaceFirst("^/", "").split("/")) {
            if (node instanceof Map<?, ?> m) {
                node = ((Map<String, Object>) m).get(part);
            } else if (node instanceof List<?> l && part.matches("\\d+") && Integer.parseInt(part) < l.size()) {
                node = l.get(Integer.parseInt(part));
            } else {
                return null;
            }
        }
        return node;
    }

    private static Integer toInt(Object o) {
        if (o instanceof List<?> l) {
            return l.size();
        }
        BigDecimal v = toMoney(o);
        return v == null ? null : v.intValue();
    }

    private static BigDecimal toMoney(Object o) {
        if (o == null) {
            return null;
        }
        try {
            return new BigDecimal(String.valueOf(o).replace(",", "").trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static String text(Object o) {
        return o == null ? null : (o instanceof Map || o instanceof List ? null : String.valueOf(o));
    }

    // ---- the rule a product can set

    /** What the latest bureau check of this loan's client says, as lines for the credit review. Blocking only where the product asks for a check. */
    List<Map<String, Object>> issues(long applicationId) {
        RequestContext c = RequestContext.get();
        Map<String, Object> a = jdbc.sql("select a.client_id, k.national_id, p.require_bureau_check required, p.max_other_loans maxLoans from loan_application a join loan_client k on k.id = a.client_id join loan_product p on p.id = a.product_id where a.id = ?")
                .param(applicationId).query().singleRow();
        boolean required = a.get("required") instanceof Number n ? n.intValue() != 0 : Boolean.TRUE.equals(a.get("required"));
        String level = required ? "BLOCK" : "WARN";
        List<Map<String, Object>> out = new ArrayList<>();
        Map<String, Object> last = jdbc.sql("select bureau_name, checked_on, active_loans, arrears, worst_status, datediff(curdate(), checked_on) age from loan_bureau_check where client_id = ? and company_id = ? and tenant_id = ? order by checked_on desc, id desc limit 1")
                .params(a.get("client_id"), c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElse(null);
        if (last == null) {
            out.add(Map.of("level", level, "text", "No credit bureau check has been done on this client"));
            return out;
        }
        if (((Number) last.get("age")).intValue() > FRESH_DAYS) {
            out.add(Map.of("level", level, "text", "The last credit bureau check (" + last.get("bureau_name") + ") is " + last.get("age") + " days old: do it again"));
        }
        int active = ((Number) last.get("active_loans")).intValue(), maxLoans = ((Number) a.get("maxLoans")).intValue();
        if (active > maxLoans) {
            out.add(Map.of("level", level, "text", last.get("bureau_name") + " reports " + active + " active loan(s) with other lenders" + (maxLoans > 0 ? " (this product allows " + maxLoans + ")" : "")));
        }
        if (((BigDecimal) last.get("arrears")).signum() > 0) {
            out.add(Map.of("level", level, "text", last.get("bureau_name") + " reports arrears of " + ((BigDecimal) last.get("arrears")).setScale(2, RoundingMode.HALF_UP) + " elsewhere"));
        }
        if (last.get("worst_status") != null && BAD_STATUS.matcher(String.valueOf(last.get("worst_status"))).find()) {
            out.add(Map.of("level", level, "text", last.get("bureau_name") + " reports a bad record: " + last.get("worst_status")));
        }
        return out;
    }

    /** Lines that stop a loan going to credit: only where the product requires a bureau check. */
    List<String> blocks(long applicationId) {
        boolean required = jdbc.sql("select p.require_bureau_check from loan_application a join loan_product p on p.id = a.product_id where a.id = ?").param(applicationId).query(Boolean.class).optional().orElse(false);
        return !required ? List.of() : issues(applicationId).stream().filter(i -> "BLOCK".equals(i.get("level"))).map(i -> String.valueOf(i.get("text"))).toList();
    }
}
