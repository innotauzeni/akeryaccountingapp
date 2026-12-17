package com.telaccount.accounting.integration;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.security.TokenService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.security.SecureRandom;
import java.util.*;

/** Webhooks, system keys and payment methods. */
@RestController
@RequestMapping("/api")
@Transactional
class IntegrationController {
    record WebhookRequest(@NotBlank @Size(max = 80) String name, @Size(max = 500) String url,
                          @NotEmpty @Size(max = 50) List<String> events, boolean active,
                          @Size(max = 300) String fetchPath, @Size(max = 200) String fetchKey, @Size(max = 20000) String template,
                          @Size(max = 4000) String headers, Boolean clearHeaders, Long endpointId, @Size(max = 300) String path) {
    }

    record EndpointRequest(@NotBlank @Size(max = 80) String name, @NotBlank @Size(max = 300) String baseUrl, @Size(max = 4000) String headers, Boolean clearHeaders, boolean active) {
    }

    record KeyRequest(@NotBlank @Size(max = 80) String name, boolean readOnly, @Min(1) @Max(3650) Integer days) {
    }

    record Method(long id, String name, Long accountId, String account, String posKind, boolean needsReference, boolean givesChange, boolean active) {
    }

    record MethodRequest(@NotBlank @Size(max = 60) String name, Long accountId, Boolean active,
                         @Pattern(regexp = "CARD|MOBILE|BANK|OTHER") String posKind, Boolean needsReference, Boolean givesChange) {
    }

    private final JdbcClient jdbc;
    private final WebhookService webhooks;
    private final LogService logs;
    private final PayloadMapper mapper;
    private final tools.jackson.databind.ObjectMapper json;
    private final SecureRandom random = new SecureRandom();

    IntegrationController(JdbcClient jdbc, WebhookService webhooks, LogService logs, PayloadMapper mapper, tools.jackson.databind.ObjectMapper json) {
        this.mapper = mapper;
        this.json = json;
        this.jdbc = jdbc;
        this.webhooks = webhooks;
        this.logs = logs;
    }

    // ---- webhooks

    @GetMapping("/webhooks")
    @PreAuthorize("hasAuthority('SET.WEBHOOK.VIEW')")
    public Map<String, Object> list() {
        RequestContext c = RequestContext.get();
        return Map.of("events", WebhookService.EVENTS,
                "webhooks", jdbc.sql("select id, name, url, events, active, fetch_path fetchPath, fetch_key_cipher is not null hasFetchKey, template, headers_cipher, endpoint_id endpointId, path from webhook where company_id = ? and tenant_id = ? order by name")
                        .params(c.companyId(), c.tenantId()).query().listOfRows().stream().map(this::withHeaderNames).toList(),
                "deliveries", jdbc.sql("""
                                select d.id, w.name webhook, d.event, d.status, d.attempts, d.response_code responseCode, d.error,
                                       cast(d.created_at as char) createdAt
                                from webhook_delivery d join webhook w on w.id = d.webhook_id
                                where w.company_id = ? and w.tenant_id = ? order by d.id desc limit 50""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    /** The signing secret is returned once, here, and never again. */
    @PostMapping("/webhooks")
    @PreAuthorize("hasAuthority('SET.WEBHOOK.CREATE')")
    public Map<String, String> create(@Valid @RequestBody WebhookRequest r) {
        RequestContext c = RequestContext.get();
        String url = target(r, c);
        String events = check(r, url);
        String secret = "whsec_" + token(24);
        String fetch = fetchPath(r);
        if (fetch != null && (r.fetchKey() == null || r.fetchKey().isBlank())) {
            throw ApiException.bad("To fetch the record, give a system key (read-only is enough). Make one under System Keys");
        }
        jdbc.sql("""
                        insert into webhook (tenant_id, company_id, name, url, secret_cipher, events, active, fetch_path, fetch_key_cipher, template, headers_cipher, endpoint_id, path, created_by, created_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.name(), url, webhooks.encrypt(secret), events, r.active(), fetch,
                        fetch == null ? null : webhooks.encrypt(r.fetchKey().trim()), template(r), webhooks.encryptHeaders(r.headers()), r.endpointId(),
                        r.endpointId() == null ? null : r.path().trim(), c.actor())).update();
        logs.audit("CREATE", "Webhook", r.name(), null, Map.of("url", url, "events", events));
        return Map.of("secret", secret);
    }

    @PutMapping("/webhooks/{id}")
    @PreAuthorize("hasAuthority('SET.WEBHOOK.EDIT')")
    public void update(@PathVariable long id, @Valid @RequestBody WebhookRequest r) {
        RequestContext c = RequestContext.get();
        String url = target(r, c);
        String events = check(r, url);
        String fetch = fetchPath(r);
        boolean newKey = r.fetchKey() != null && !r.fetchKey().isBlank();
        // headers left empty keep the ones already saved; they are replaced when new ones are written, and removed on request
        String newHeaders = webhooks.encryptHeaders(r.headers());
        if (fetch != null && !newKey && jdbc.sql("select count(*) from webhook where id = ? and fetch_key_cipher is not null").param(id).query(Long.class).single() == 0) {
            throw ApiException.bad("To fetch the record, give a system key (read-only is enough). Make one under System Keys");
        }
        // an empty key keeps the one already stored; taking the fetch address away drops the key too
        if (jdbc.sql("update webhook set name = ?, url = ?, endpoint_id = ?, path = ?, events = ?, active = ?, fetch_path = ?, fetch_key_cipher = case when ? is null then null when ? then ? else fetch_key_cipher end, template = ?, "
                + "headers_cipher = case when ? then null when ? is not null then ? else headers_cipher end where id = ? and company_id = ? and tenant_id = ?")
                .params(Arrays.asList(r.name(), url, r.endpointId(), r.endpointId() == null ? null : r.path().trim(), events, r.active(), fetch, fetch, newKey, newKey ? webhooks.encrypt(r.fetchKey().trim()) : null, template(r),
                        Boolean.TRUE.equals(r.clearHeaders()), newHeaders, newHeaders, id, c.companyId(), c.tenantId())).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "Webhook", id, null, Map.of("url", url, "events", events, "active", r.active()));
    }

    @DeleteMapping("/webhooks/{id}")
    @PreAuthorize("hasAuthority('SET.WEBHOOK.DELETE')")
    public void delete(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        jdbc.sql("delete from webhook where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).update();
        logs.audit("DELETE", "Webhook", id, null, null);
    }

    @PostMapping("/webhooks/{id}/test")
    @PreAuthorize("hasAuthority('SET.WEBHOOK.EDIT')")
    public void test(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from webhook where id = ? and company_id = ? and tenant_id = ? and active")
                .params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Save it as active first");
        }
        webhooks.enqueue(id, "test.ping", c.companyId(), c.branchId(), "0");
    }

    private Map<String, Object> withHeaderNames(Map<String, Object> row) {
        Map<String, Object> out = new LinkedHashMap<>(row);
        Object cipher = out.remove("headers_cipher");
        out.put("headerNames", cipher == null ? List.of() : webhooks.headerNames((String) cipher));
        return out;
    }

    private String fetchPath(WebhookRequest r) {
        if (r.fetchPath() == null || r.fetchPath().isBlank()) {
            return null;
        }
        String p = r.fetchPath().trim();
        Loopback.requireOwnApi(p.replace("{recordId}", "x"));
        return p;
    }

    private String template(WebhookRequest r) {
        if (r.template() == null || r.template().isBlank()) {
            return null;
        }
        try {
            json.readTree(r.template());
        } catch (RuntimeException e) {
            throw ApiException.bad("The template is not valid JSON");
        }
        return r.template();
    }

    record Preview(@NotBlank @Size(max = 20000) String template, @NotBlank @Size(max = 100000) String sample) {
    }

    /** Shows what the other system would receive for a sample record, without sending anything. */
    @PostMapping("/webhooks/try")
    @PreAuthorize("hasAuthority('SET.WEBHOOK.VIEW')")
    public tools.jackson.databind.JsonNode tryOut(@Valid @RequestBody Preview p) {
        tools.jackson.databind.JsonNode template, sample;
        try {
            template = json.readTree(p.template());
            sample = json.readTree(p.sample());
        } catch (RuntimeException e) {
            throw ApiException.bad("The template or the sample is not valid JSON");
        }
        return mapper.map(template, new PayloadMapper.Scope(sample, sample, json.createArrayNode()));
    }

    /** Where this webhook sends: a saved connection's base address and the path, or a full address. */
    private String target(WebhookRequest r, RequestContext c) {
        if (r.endpointId() == null) {
            if (r.url() == null || r.url().isBlank()) {
                throw ApiException.bad("Choose a connection and give the path, or give the full address");
            }
            return r.url().trim();
        }
        String base = jdbc.sql("select base_url from integration_endpoint where id = ? and company_id = ? and tenant_id = ?").params(r.endpointId(), c.companyId(), c.tenantId())
                .query(String.class).optional().orElseThrow(() -> ApiException.bad("That connection does not exist"));
        String path = r.path() == null ? "" : r.path().trim();
        if (!path.startsWith("/") || path.contains(" ") || path.length() > 300) {
            throw ApiException.bad("The path must start with / , for example /api/invoices");
        }
        return base + path;
    }

    private String check(WebhookRequest r, String url) {
        webhooks.requireAllowed(url);
        if (r.events().contains("*")) {
            return "*";
        }
        if (!WebhookService.EVENTS.keySet().containsAll(r.events())) {
            throw ApiException.bad("Unknown event");
        }
        return String.join(",", r.events());
    }

    // ---- saved connections: a base address and headers, written once

    @GetMapping("/connections")
    @PreAuthorize("hasAuthority('SET.WEBHOOK.VIEW')")
    public List<Map<String, Object>> connections() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select e.id, e.name, e.base_url baseUrl, e.active, e.headers_cipher, (select count(*) from webhook w where w.endpoint_id = e.id) usedBy from integration_endpoint e where e.company_id = ? and e.tenant_id = ? order by e.name")
                .params(c.companyId(), c.tenantId()).query().listOfRows().stream().map(this::withHeaderNames).toList();
    }

    @PostMapping("/connections")
    @PreAuthorize("hasAuthority('SET.WEBHOOK.CREATE')")
    public Map<String, Object> addConnection(@Valid @RequestBody EndpointRequest r) {
        RequestContext c = RequestContext.get();
        String base = baseUrl(r.baseUrl());
        try {
            jdbc.sql("insert into integration_endpoint (tenant_id, company_id, name, base_url, headers_cipher, active, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), r.name().trim(), base, webhooks.encryptHeaders(r.headers()), r.active(), c.actor())).update();
        } catch (org.springframework.dao.DuplicateKeyException e) {
            throw ApiException.bad("There is already a connection with that name");
        }
        logs.audit("CREATE", "Connection", r.name(), null, Map.of("baseUrl", base));
        return Map.of("baseUrl", base);
    }

    @PutMapping("/connections/{id}")
    @PreAuthorize("hasAuthority('SET.WEBHOOK.EDIT')")
    public void editConnection(@PathVariable long id, @Valid @RequestBody EndpointRequest r) {
        RequestContext c = RequestContext.get();
        String base = baseUrl(r.baseUrl());
        String newHeaders = webhooks.encryptHeaders(r.headers());
        try {
            if (jdbc.sql("update integration_endpoint set name = ?, base_url = ?, active = ?, headers_cipher = case when ? then null when ? is not null then ? else headers_cipher end where id = ? and company_id = ? and tenant_id = ?")
                    .params(Arrays.asList(r.name().trim(), base, r.active(), Boolean.TRUE.equals(r.clearHeaders()), newHeaders, newHeaders, id, c.companyId(), c.tenantId())).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (org.springframework.dao.DuplicateKeyException e) {
            throw ApiException.bad("There is already a connection with that name");
        }
        // webhooks that use it show the new address
        jdbc.sql("update webhook w set w.url = concat(?, w.path) where w.endpoint_id = ? and w.company_id = ?").params(base, id, c.companyId()).update();
        logs.audit("UPDATE", "Connection", id, null, Map.of("baseUrl", base));
    }

    @DeleteMapping("/connections/{id}")
    @PreAuthorize("hasAuthority('SET.WEBHOOK.DELETE')")
    public void deleteConnection(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from webhook where endpoint_id = ? and company_id = ?").params(id, c.companyId()).query(Long.class).single() > 0) {
            throw ApiException.bad("A webhook still uses this connection. Change or delete that webhook first");
        }
        jdbc.sql("delete from integration_endpoint where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).update();
        logs.audit("DELETE", "Connection", id, null, null);
    }

    /** Opens the address from this server, with the connection's headers, to show that it can be reached. */
    @PostMapping("/connections/{id}/test")
    @PreAuthorize("hasAuthority('SET.WEBHOOK.EDIT')")
    public Map<String, Object> testConnection(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        var rows = jdbc.sql("select base_url, headers_cipher from integration_endpoint where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query().listOfRows();
        if (rows.isEmpty()) {
            throw ApiException.notFound();
        }
        return webhooks.probe((String) rows.getFirst().get("base_url"), webhooks.headers((String) rows.getFirst().get("headers_cipher")));
    }

    private String baseUrl(String raw) {
        String v = raw.trim();
        while (v.endsWith("/")) {
            v = v.substring(0, v.length() - 1);
        }
        java.net.URI u;
        try {
            u = java.net.URI.create(v);
        } catch (IllegalArgumentException e) {
            throw ApiException.bad("That is not a valid address");
        }
        if (u.getQuery() != null || u.getFragment() != null) {
            throw ApiException.bad("The base address is the start of the address only, for example http://server:8090, without a question mark or #");
        }
        webhooks.requireAllowed(v);
        return v;
    }

    // ---- system keys

    @GetMapping("/api-keys")
    @PreAuthorize("hasAuthority('SET.APIKEY.VIEW')")
    public List<Map<String, Object>> keys() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select k.id, k.name, k.prefix, k.read_only readOnly, u.email actsAs, cast(k.created_at as char) createdAt,
                               cast(k.expires_at as char) expiresAt, cast(k.last_used_at as char) lastUsedAt,
                               k.revoked_at is not null revoked
                        from api_key k join app_user u on u.id = k.user_id
                        where k.company_id = ? and k.tenant_id = ? order by k.id desc""")
                .params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    /** A key acts as the person who made it, within this company. It is shown once; only its hash is kept. */
    @PostMapping("/api-keys")
    @PreAuthorize("hasAuthority('SET.APIKEY.CREATE')")
    public Map<String, String> createKey(@Valid @RequestBody KeyRequest r) {
        RequestContext c = RequestContext.get();
        if (c.owner() || c.impersonatorId() != null) {
            throw ApiException.forbidden("Sign in as a user of the organisation to create a key for it");
        }
        String key = "ak_" + token(32);
        jdbc.sql("""
                        insert into api_key (tenant_id, company_id, user_id, name, prefix, key_hash, read_only, expires_at, created_by, created_at)
                        values (?, ?, ?, ?, ?, ?, ?, if(? is null, null, utc_timestamp(6) + interval ? day), ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), c.userId(), r.name(), key.substring(0, 10), TokenService.hash(key),
                        r.readOnly(), r.days(), r.days(), c.actor()))
                .update();
        logs.audit("CREATE", "ApiKey", r.name(), null, Map.of("readOnly", r.readOnly()));
        return Map.of("key", key);
    }

    @DeleteMapping("/api-keys/{id}")
    @PreAuthorize("hasAuthority('SET.APIKEY.DELETE')")
    public void revoke(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        jdbc.sql("update api_key set revoked_at = utc_timestamp(6) where id = ? and company_id = ? and tenant_id = ? and revoked_at is null")
                .params(id, c.companyId(), c.tenantId()).update();
        logs.audit("REVOKE", "ApiKey", id, null, null);
    }

    // ---- payment methods

    @GetMapping("/payment-methods")
    public PageResult<Method> methods(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        // Anyone recording money needs the list, not only whoever maintains it.
        if (c.permissions().stream().noneMatch(p -> p.startsWith("SET.PAYMETHOD.") || p.startsWith("AR.RECEIPT.") || p.startsWith("AP.PAYMENT."))) {
            throw ApiException.forbidden("You do not have permission for this action");
        }
        List<Method> rows = jdbc.sql("""
                        select m.id, m.name, m.account_id, concat(a.code, ' ', a.name) account, m.pos_kind, m.needs_reference, m.gives_change, m.active
                        from payment_method m left join account a on a.id = m.account_id
                        where m.company_id = ? and m.tenant_id = ? order by m.name""")
                .params(c.companyId(), c.tenantId()).query(Method.class).list();
        return Listing.inMemory(rows, params, Method::name);
    }

    @PostMapping("/payment-methods")
    @PreAuthorize("hasAuthority('SET.PAYMETHOD.CREATE')")
    public void addMethod(@Valid @RequestBody MethodRequest r) {
        save(null, r);
    }

    @PutMapping("/payment-methods/{id}")
    @PreAuthorize("hasAuthority('SET.PAYMETHOD.EDIT')")
    public void editMethod(@PathVariable long id, @Valid @RequestBody MethodRequest r) {
        save(id, r);
    }

    private void save(Long id, MethodRequest r) {
        RequestContext c = RequestContext.get();
        if (r.accountId() != null && jdbc.sql("select count(*) from account where id = ? and company_id = ? and tenant_id = ?")
                .params(r.accountId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown account");
        }
        boolean active = !Boolean.FALSE.equals(r.active()), reference = Boolean.TRUE.equals(r.needsReference()), change = Boolean.TRUE.equals(r.givesChange());
        String kind = r.posKind() == null || r.posKind().isBlank() ? "OTHER" : r.posKind();
        try {
            if (id == null) {
                jdbc.sql("insert into payment_method (tenant_id, company_id, name, account_id, active, pos_kind, needs_reference, gives_change) values (?, ?, ?, ?, ?, ?, ?, ?)")
                        .params(Arrays.asList(c.tenantId(), c.companyId(), r.name(), r.accountId(), active, kind, reference, change)).update();
            } else if (jdbc.sql("update payment_method set name = ?, account_id = ?, active = ?, pos_kind = ?, needs_reference = ?, gives_change = ? where id = ? and company_id = ? and tenant_id = ?")
                    .params(Arrays.asList(r.name(), r.accountId(), active, kind, reference, change, id, c.companyId(), c.tenantId())).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That payment method already exists");
        }
        logs.audit("SAVE", "PaymentMethod", r.name(), null, r);
    }

    private String token(int bytes) {
        byte[] b = new byte[bytes];
        random.nextBytes(b);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
    }
}
