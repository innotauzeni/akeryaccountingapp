package com.telaccount.accounting.integration;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

import java.util.*;

/**
 * Connectors: the way to join this system to another one without writing code. The other system posts its own JSON to a connector's address; the connector's
 * steps turn that JSON into calls to this system's API, one item at a time, and answer for each item. Items that carry a key are never processed twice.
 */
@RestController
class ConnectorController {
    record Save(@NotBlank @Size(max = 80) String name, @Size(max = 300) String description, @NotBlank @Size(max = 60000) String spec, Boolean active, Long branchId) {
    }

    record Try(@NotBlank @Size(max = 60000) String spec, @NotBlank @Size(max = 200000) String sample) {
    }

    private static final int MAX_ITEMS = 500;
    private static final int MAX_STEPS = 10;

    private final JdbcClient jdbc;
    private final PayloadMapper mapper;
    private final Loopback loopback;
    private final ObjectMapper json;
    private final LogService logs;
    private final WebhookService webhooks;

    ConnectorController(JdbcClient jdbc, PayloadMapper mapper, Loopback loopback, ObjectMapper json, LogService logs, WebhookService webhooks) {
        this.webhooks = webhooks;
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.loopback = loopback;
        this.json = json;
        this.logs = logs;
    }

    // ---- looking after connectors

    @GetMapping("/api/connectors")
    @PreAuthorize("hasAuthority('SET.CONNECTOR.VIEW')")
    List<Map<String, Object>> list() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select k.id, k.name, k.description, k.spec, k.active, k.branch_id branchId, cast(k.updated_at as char) updatedAt,
                               (select count(*) from integration_inbound_log l where l.connector_id = k.id and l.status = 'OK') processed,
                               (select count(*) from integration_inbound_log l where l.connector_id = k.id and l.status = 'FAILED') failed
                        from integration_connector k where k.company_id = ? and k.tenant_id = ? order by k.name""")
                .params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    @PostMapping("/api/connectors")
    @PreAuthorize("hasAuthority('SET.CONNECTOR.CREATE')")
    Map<String, Object> create(@Valid @RequestBody Save r) {
        RequestContext c = RequestContext.get();
        validate(r.spec());
        branchOk(r.branchId(), c);
        var holder = new org.springframework.jdbc.support.GeneratedKeyHolder();
        jdbc.sql("insert into integration_connector (tenant_id, company_id, branch_id, name, description, spec, active, created_by, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6), utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.branchId(), r.name().trim(), r.description(), r.spec(), r.active() == null || r.active(), c.actor())).update(holder);
        long id = holder.getKey().longValue();
        logs.audit("CREATE", "Connector", id, null, Map.of("name", r.name()));
        return Map.of("id", id);
    }

    @PutMapping("/api/connectors/{id}")
    @PreAuthorize("hasAuthority('SET.CONNECTOR.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody Save r) {
        RequestContext c = RequestContext.get();
        validate(r.spec());
        branchOk(r.branchId(), c);
        if (jdbc.sql("update integration_connector set name = ?, description = ?, spec = ?, active = ?, branch_id = ?, updated_at = utc_timestamp(6) where id = ? and company_id = ? and tenant_id = ?")
                .params(Arrays.asList(r.name().trim(), r.description(), r.spec(), r.active() == null || r.active(), r.branchId(), id, c.companyId(), c.tenantId())).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "Connector", id, null, Map.of("name", r.name()));
    }

    @DeleteMapping("/api/connectors/{id}")
    @PreAuthorize("hasAuthority('SET.CONNECTOR.DELETE')")
    void delete(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("delete from integration_connector where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).update() > 0) {
            jdbc.sql("delete from integration_inbound_log where connector_id = ? and tenant_id = ?").params(id, c.tenantId()).update();
        }
        logs.audit("DELETE", "Connector", id, null, null);
    }

    @GetMapping("/api/connectors/{id}/log")
    @PreAuthorize("hasAuthority('SET.CONNECTOR.VIEW')")
    List<Map<String, Object>> log(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        own(id, c);
        return jdbc.sql("select id, ext_key `key`, status, error, left(result, 600) result, created_by `by`, cast(created_at as char) `at` from integration_inbound_log where connector_id = ? and tenant_id = ? order by id desc limit 100")
                .params(id, c.tenantId()).query().listOfRows();
    }

    /** Shows what a connector would send for a sample, without sending anything: the way to get a mapping right. */
    @PostMapping("/api/connectors/try")
    @PreAuthorize("hasAuthority('SET.CONNECTOR.VIEW')")
    Map<String, Object> tryOut(@Valid @RequestBody Try r) {
        JsonNode spec = validate(r.spec());
        JsonNode sample = parse(r.sample(), "The sample");
        List<Map<String, Object>> out = new ArrayList<>();
        int i = 0;
        for (JsonNode item : items(spec, sample)) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("index", i++);
            try {
                PayloadMapper.Scope scope0 = new PayloadMapper.Scope(item, sample, json.createArrayNode());
                row.put("key", key(spec, scope0));
                List<Map<String, Object>> calls = new ArrayList<>();
                ArrayNode steps = json.createArrayNode();
                for (JsonNode step : spec.get("steps")) {
                    PayloadMapper.Scope scope = new PayloadMapper.Scope(item, sample, steps);
                    if (step.has("enrich")) {
                        Map<String, Object> look = new LinkedHashMap<>();
                        JsonNode en = step.get("enrich");
                        look.put("method", "GET");
                        look.put("path", en.path("lookup").path("path").asText() + "?q=…");
                        look.put("note", "For each of the " + en.path("list").asText() + ", the one record whose " + lookupFields(en.path("lookup")) + " is exactly " + en.path("lookup").path("value").asText() + " is found, and its number is kept as " + en.path("as").asText());
                        calls.add(look);
                        steps.addNull();
                        continue;
                    }
                    if (step.has("lookup")) {
                        Map<String, Object> look = new LinkedHashMap<>();
                        String wanted = PayloadMapper.render(mapper.map(json.valueToTree(step.get("lookup").path("value").asText()), scope));
                        look.put("method", "GET");
                        look.put("path", step.get("lookup").path("path").asText() + "?q=" + wanted);
                        look.put("note", "Then the one record whose " + lookupFields(step.get("lookup")) + " is exactly \"" + wanted + "\" is used");
                        calls.add(look);
                        steps.addNull();
                        continue;
                    }
                    Map<String, Object> call = new LinkedHashMap<>();
                    call.put("method", step.path("method").asText("POST").toUpperCase(Locale.ROOT));
                    call.put("path", PayloadMapper.render(mapper.map(json.valueToTree(step.get("path").asText()), scope)));
                    JsonNode body = step.has("body") ? mapper.map(step.get("body"), scope) : null;
                    if (body != null) {
                        call.put("body", body);
                    }
                    if (step.has("when") && !truthy(mapper.map(json.valueToTree("{{" + step.get("when").asText() + "}}"), scope))) {
                        call.put("skipped", "The condition is not met for this item");
                    }
                    calls.add(call);
                    steps.addNull();
                }
                row.put("calls", calls);
            } catch (ApiException e) {
                row.put("error", e.getMessage());
            }
            out.add(row);
            if (i >= 20) {
                break;
            }
        }
        return Map.of("items", out, "note", "Nothing was sent. A step that uses the answer of an earlier step (steps[0].id) shows empty here, because no step was run.");
    }

    // ---- what a connector can create

    private volatile JsonNode catalog;

    /** Every place a record can be created, with the fields it takes: written from the API's own description when the system is built. */
    @GetMapping("/api/connectors/catalog")
    @PreAuthorize("hasAuthority('SET.CONNECTOR.VIEW')")
    JsonNode catalog() {
        if (catalog == null) {
            try (java.io.InputStream in = new org.springframework.core.io.ClassPathResource("connector-catalog.json").getInputStream()) {
                catalog = json.readTree(in.readAllBytes());
            } catch (java.io.IOException e) {
                throw ApiException.bad("The list of places to create records is missing from this build");
            }
        }
        return catalog;
    }

    // ---- the door other systems knock on

    @PostMapping("/api/inbound/{id}")
    @PreAuthorize("isAuthenticated()")
    Map<String, Object> receive(@PathVariable long id, @RequestBody JsonNode body, @RequestHeader("Authorization") String authorization,
                                @RequestHeader(value = "X-Branch-Id", required = false) Long branchHeader) {
        RequestContext c = RequestContext.get();
        if (c.companyId() == null) {
            throw ApiException.bad("Select a company first");
        }
        var rows = jdbc.sql("select name, spec, branch_id, active from integration_connector where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query().listOfRows();
        if (rows.isEmpty()) {
            throw ApiException.notFound();
        }
        var k = rows.getFirst();
        if (!Flags.is(k.get("active"))) {
            throw ApiException.bad("This connector is switched off");
        }
        JsonNode spec = validate((String) k.get("spec"));
        Long branch = branchHeader;
        if (k.get("branch_id") != null) {
            branch = ((Number) k.get("branch_id")).longValue();
        }
        return execute(id, c, spec, body, authorization, branch);
    }

    /** Works through every item of a document, one at a time, and answers for each. */
    private Map<String, Object> execute(long id, RequestContext c, JsonNode spec, JsonNode body, String authorization, Long branch) {
        List<JsonNode> items = items(spec, body);
        if (items.isEmpty()) {
            throw ApiException.bad("The document holds nothing to process");
        }
        if (items.size() > MAX_ITEMS) {
            throw ApiException.bad("Send up to " + MAX_ITEMS + " items at a time");
        }
        List<Map<String, Object>> results = new ArrayList<>();
        int ok = 0, failed = 0, skipped = 0;
        int index = 0;
        for (JsonNode item : items) {
            Map<String, Object> r = processOne(id, c, spec, item, body, authorization, branch);
            r.put("index", index++);
            switch ((String) r.get("status")) {
                case "OK" -> ok++;
                case "SKIPPED" -> skipped++;
                default -> failed++;
            }
            results.add(r);
        }
        return Map.of("received", items.size(), "succeeded", ok, "skipped", skipped, "failed", failed, "results", results);
    }

    // ---- a connector that fetches its own data

    record Sample(@NotBlank @Size(max = 60000) String spec) {
    }

    /** Fetches the connector's source now and works through it, as if the other system had posted it. */
    @PostMapping("/api/connectors/{id}/pull")
    @PreAuthorize("hasAuthority('SET.CONNECTOR.EDIT')")
    Map<String, Object> pull(@PathVariable long id, @RequestHeader("Authorization") String authorization, @RequestHeader(value = "X-Branch-Id", required = false) Long branchHeader) {
        RequestContext c = RequestContext.get();
        var rows = jdbc.sql("select spec, branch_id, active from integration_connector where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query().listOfRows();
        if (rows.isEmpty()) {
            throw ApiException.notFound();
        }
        if (!Flags.is(rows.getFirst().get("active"))) {
            throw ApiException.bad("This connector is switched off");
        }
        JsonNode spec = validate((String) rows.getFirst().get("spec"));
        if (!spec.has("source")) {
            throw ApiException.bad("This connector has no source to fetch from. It receives what the other system posts");
        }
        Long branch = branchHeader;
        if (rows.getFirst().get("branch_id") != null) {
            branch = ((Number) rows.getFirst().get("branch_id")).longValue();
        }
        JsonNode body = fetchSource(spec.get("source"), c);
        Map<String, Object> out = new LinkedHashMap<>(execute(id, c, spec, body, authorization, branch));
        logs.audit("PULL", "Connector", id, null, Map.of("received", out.get("received"), "failed", out.get("failed")));
        return out;
    }

    /** Fetches the source and shows the start of it, to write a mapping against real data. Arrays are cut to their first three items. */
    @PostMapping("/api/connectors/sample")
    @PreAuthorize("hasAnyAuthority('SET.CONNECTOR.CREATE','SET.CONNECTOR.EDIT')")
    JsonNode sample(@Valid @RequestBody Sample r) {
        JsonNode spec = validate(r.spec());
        if (!spec.has("source")) {
            throw ApiException.bad("Say where the data comes from first");
        }
        return shorten(fetchSource(spec.get("source"), RequestContext.get()), 0);
    }

    private JsonNode fetchSource(JsonNode source, RequestContext c) {
        String path = source.path("path").asText("");
        Map<String, String> headers = Map.of();
        String url;
        if (source.hasNonNull("connection")) {
            var rows = jdbc.sql("select base_url, headers_cipher, active from integration_endpoint where company_id = ? and tenant_id = ? and name = ?").params(c.companyId(), c.tenantId(), source.get("connection").asText()).query().listOfRows();
            if (rows.isEmpty()) {
                throw ApiException.bad("There is no connection called \"" + source.get("connection").asText() + "\". Add it under Settings → Webhooks → Connections");
            }
            if (!Flags.is(rows.getFirst().get("active"))) {
                throw ApiException.bad("The connection is switched off");
            }
            url = rows.getFirst().get("base_url") + path;
            headers = webhooks.headers((String) rows.getFirst().get("headers_cipher"));
        } else {
            url = source.get("url").asText();
        }
        return webhooks.fetchJson(url, headers);
    }

    private JsonNode shorten(JsonNode n, int depth) {
        if (n.isArray()) {
            ArrayNode out = json.createArrayNode();
            int i = 0;
            for (JsonNode e : n) {
                if (i++ >= 3) {
                    break;
                }
                out.add(shorten(e, depth + 1));
            }
            return out;
        }
        if (n.isObject()) {
            ObjectNode out = json.createObjectNode();
            for (Map.Entry<String, JsonNode> e : n.properties()) {
                out.set(e.getKey(), shorten(e.getValue(), depth + 1));
            }
            return out;
        }
        return n;
    }

    private Map<String, Object> processOne(long connector, RequestContext c, JsonNode spec, JsonNode item, JsonNode root, String authorization, Long branch) {
        Map<String, Object> out = new LinkedHashMap<>();
        String key = null;
        try {
            key = key(spec, new PayloadMapper.Scope(item, root, json.createArrayNode()));
        } catch (ApiException e) {
            out.put("status", "FAILED");
            out.put("error", e.getMessage());
            record(connector, c, null, null, "FAILED", null, e.getMessage());
            return out;
        }
        out.put("key", key);
        Long logId = null;
        if (key != null) {
            // claiming the key first means two copies of the same item, sent together, are processed once
            int claimed = jdbc.sql("insert ignore into integration_inbound_log (connector_id, tenant_id, ext_key, claim_key, status, created_by, created_at) values (?, ?, ?, ?, 'RUNNING', ?, utc_timestamp(6))")
                    .params(connector, c.tenantId(), key, key, c.actor()).update();
            if (claimed == 0) {
                var seen = jdbc.sql("select status, left(result, 2000) result from integration_inbound_log where connector_id = ? and claim_key = ?").params(connector, key).query().listOfRows();
                out.put("status", "SKIPPED");
                out.put("error", seen.isEmpty() || "RUNNING".equals(seen.getFirst().get("status")) ? "This item is being processed" : "Already processed");
                return out;
            }
            logId = jdbc.sql("select id from integration_inbound_log where connector_id = ? and claim_key = ?").params(connector, key).query(Long.class).single();
        }
        ArrayNode steps = json.createArrayNode();
        List<Map<String, Object>> done = new ArrayList<>();
        String error = null;
        int n = 0;
        try {
            JsonNode work = item;
            for (JsonNode step : spec.get("steps")) {
                n++;
                PayloadMapper.Scope scope = new PayloadMapper.Scope(work, root, steps);
                if (step.has("when") && !truthy(mapper.map(json.valueToTree("{{" + step.get("when").asText() + "}}"), scope))) {
                    steps.addNull();
                    done.add(Map.of("step", n, "skipped", true));
                    continue;
                }
                if (step.has("enrich")) {
                    // each line gets the number of the record it names, found once here, before the document is made
                    if (work == item) {
                        work = item.deepCopy();
                    }
                    JsonNode en = step.get("enrich");
                    JsonNode list = mapper.resolve(en.get("list").asText().trim(), new PayloadMapper.Scope(work, root, steps));
                    if (list == null || !list.isArray()) {
                        throw ApiException.bad("there is no list called " + en.get("list").asText() + " in this item");
                    }
                    int line = 0;
                    for (JsonNode element : list) {
                        line++;
                        try {
                            JsonNode rec = lookup(en.get("lookup"), new PayloadMapper.Scope(element, root, steps), authorization, branch, c, n);
                            if (element instanceof ObjectNode obj) {
                                obj.set(en.get("as").asText(), rec.get("id"));
                            }
                        } catch (ApiException e) {
                            throw ApiException.bad("line " + line + ": " + e.getMessage());
                        }
                    }
                    steps.addNull();
                    done.add(Map.of("step", n, "found", list.size()));
                    continue;
                }
                if (step.has("lookup")) {
                    JsonNode found = lookup(step.get("lookup"), scope, authorization, branch, c, n);
                    steps.add(found);
                    done.add(Map.of("step", n, "found", true));
                    continue;
                }
                String method = step.path("method").asText("POST");
                String path = PayloadMapper.render(mapper.map(json.valueToTree(step.get("path").asText()), scope));
                JsonNode body = step.has("body") ? mapper.map(step.get("body"), scope) : null;
                Loopback.Answer a = loopback.call(method, path, body, authorization, branch, c.companyId());
                if (!a.ok()) {
                    error = "Step " + n + " (" + method.toUpperCase(Locale.ROOT) + " " + path + ") " + Loopback.reason(a) + sent(body);
                    done.add(Map.of("step", n, "status", a.status()));
                    break;
                }
                steps.add(a.body() == null ? json.valueToTree(a.raw() == null ? "" : a.raw()) : a.body());
                done.add(Map.of("step", n, "status", a.status()));
            }
        } catch (ApiException e) {
            error = "Step " + n + ": " + e.getMessage();
        }
        out.put("steps", done);
        if (error != null) {
            out.put("status", "FAILED");
            out.put("error", error);
            record(connector, c, key, logId, "FAILED", null, error);
            return out;
        }
        JsonNode last = steps.isEmpty() ? null : steps.get(steps.size() - 1);
        out.put("status", "OK");
        if (last != null && !last.isNull()) {
            out.put("result", last);
        }
        record(connector, c, key, logId, "OK", last == null ? null : last.toString(), null);
        return out;
    }

    /** The fields a lookup compares: its "match" list, or code, name and number. */
    private static String lookupFields(JsonNode lk) {
        List<String> names = new ArrayList<>();
        if (lk.has("match")) {
            lk.get("match").forEach(m -> names.add(m.asText()));
        } else {
            names.addAll(List.of("code", "name", "number"));
        }
        return String.join(" or ", names);
    }

    /**
     * Finds the one record a value names, for a field that needs the record's number here: searches the list, then keeps only the records whose
     * code, name or number is exactly the value, so a partly matching name never picks the wrong record. It is an error unless exactly one is found.
     */
    private JsonNode lookup(JsonNode lk, PayloadMapper.Scope scope, String authorization, Long branch, RequestContext c, int n) {
        String wanted = PayloadMapper.render(mapper.map(json.valueToTree(lk.path("value").asText()), scope)).trim();
        String path = lk.path("path").asText();
        if (wanted.isEmpty()) {
            throw ApiException.bad("the value to look up in " + path + " is empty for this item");
        }
        Loopback.Answer a = loopback.call("GET", path + "?size=50&q=" + java.net.URLEncoder.encode(wanted, java.nio.charset.StandardCharsets.UTF_8), null, authorization, branch, c.companyId());
        if (!a.ok()) {
            throw ApiException.bad("looking up \"" + wanted + "\" in " + path + " failed. " + Loopback.reason(a));
        }
        JsonNode list = a.body() != null && a.body().has("items") ? a.body().get("items") : a.body();
        List<String> fields = new ArrayList<>();
        if (lk.has("match")) {
            lk.get("match").forEach(m -> fields.add(m.asText()));
        } else {
            fields.addAll(List.of("code", "name", "number"));
        }
        List<JsonNode> hits = new ArrayList<>();
        if (list != null && list.isArray()) {
            for (JsonNode rec : list) {
                if (fields.stream().anyMatch(fl -> rec.hasNonNull(fl) && rec.get(fl).asText().trim().equalsIgnoreCase(wanted))) {
                    hits.add(rec);
                }
            }
        }
        if (hits.isEmpty()) {
            throw ApiException.bad("nothing in " + path + " has a " + lookupFields(lk) + " of \"" + wanted + "\". Create it first, or correct the value");
        }
        if (hits.size() > 1) {
            throw ApiException.bad("more than one record in " + path + " has a " + lookupFields(lk) + " of \"" + wanted + "\", so it is not clear which is meant");
        }
        return hits.getFirst();
    }

    /** What a failed step sent, so a mapping that sent nothing, or the wrong thing, is plain to see. */
    private String sent(JsonNode body) {
        if (body == null) {
            return ". The step sent no body: add \"body\": { ... } to it";
        }
        String text = body.toString();
        return ". Sent: " + (text.length() > 300 ? text.substring(0, 300) + "…" : text);
    }

    private void record(long connector, RequestContext c, String key, Long logId, String status, String result, String error) {
        String shortResult = result == null || result.length() <= 8000 ? result : result.substring(0, 8000);
        String shortError = error == null || error.length() <= 500 ? error : error.substring(0, 500);
        if (logId != null) {
            // a failed item gives its key back, so it can be sent again once the cause is fixed
            jdbc.sql("update integration_inbound_log set status = ?, result = ?, error = ?, claim_key = if(? = 'OK', claim_key, null) where id = ?")
                    .params(status, shortResult, shortError, status, logId).update();
        } else {
            jdbc.sql("insert into integration_inbound_log (connector_id, tenant_id, ext_key, status, result, error, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(connector, c.tenantId(), key, status, shortResult, shortError, c.actor()).update();
        }
    }

    // ---- reading the definition

    private JsonNode validate(String text) {
        JsonNode spec = parse(text, "The definition");
        if (!spec.isObject() || !spec.has("steps") || !spec.get("steps").isArray() || spec.get("steps").isEmpty() || spec.get("steps").size() > MAX_STEPS) {
            throw ApiException.bad("The definition needs a list of \"steps\" with between 1 and " + MAX_STEPS + " steps");
        }
        if (spec.has("source")) {
            JsonNode src = spec.get("source");
            if (!src.isObject() || !(src.hasNonNull("connection") || src.hasNonNull("url"))) {
                throw ApiException.bad("\"source\" needs a \"connection\" (the name of a saved connection) with a \"path\", or a full \"url\"");
            }
            if (src.hasNonNull("method") && !src.get("method").asText().equalsIgnoreCase("GET")) {
                throw ApiException.bad("A source is read with GET");
            }
            if (src.hasNonNull("path") && !src.get("path").asText().startsWith("/")) {
                throw ApiException.bad("The path of the source must start with /");
            }
            if (src.hasNonNull("url") && !src.get("url").asText().matches("(?i)https?://[^\\s]+")) {
                throw ApiException.bad("The url of the source must start with http:// or https://");
            }
        }
        int n = 0;
        for (JsonNode step : spec.get("steps")) {
            n++;
            if (step.isObject() && step.has("enrich")) {
                JsonNode en = step.get("enrich");
                JsonNode lk = en.path("lookup");
                String lp = lk.path("path").asText("");
                if (!en.hasNonNull("list") || !en.path("as").asText("").matches("[A-Za-z_][A-Za-z0-9_]*") || !lp.startsWith("/api/") || lp.contains("?") || !lk.hasNonNull("value")) {
                    throw ApiException.bad("Step " + n + ": an enrich step needs a \"list\", a name to store the result as, and a lookup with a path such as /api/accounts and a value");
                }
                Loopback.requireOwnApi(lp);
                continue;
            }
            if (step.isObject() && step.has("lookup")) {
                JsonNode lk = step.get("lookup");
                String lp = lk.path("path").asText("");
                if (!lp.startsWith("/api/") || lp.contains("?") || !lk.hasNonNull("value")) {
                    throw ApiException.bad("Step " + n + ": a lookup needs a \"path\" such as /api/customers (without ?) and a \"value\" to look for");
                }
                Loopback.requireOwnApi(lp);
                continue;
            }
            if (!step.isObject() || !step.has("path") || !step.get("path").isString()) {
                throw ApiException.bad("Step " + n + " needs a \"path\", for example \"/api/customers\"");
            }
            if (!step.path("method").asText("POST").toUpperCase(Locale.ROOT).matches("GET|POST|PUT|PATCH|DELETE")) {
                throw ApiException.bad("Step " + n + ": the method must be GET, POST, PUT, PATCH or DELETE");
            }
            Loopback.requireOwnApi(step.get("path").asText().replaceAll("\\{\\{.*?\\}\\}", "x"));
            if (!step.get("path").asText().startsWith("/api/")) {
                throw ApiException.bad("Step " + n + ": the path must start with /api/");
            }
        }
        return spec;
    }

    private JsonNode parse(String text, String what) {
        try {
            return json.readTree(text);
        } catch (RuntimeException e) {
            throw ApiException.bad(what + " is not valid JSON: " + (e.getMessage() == null ? "" : e.getMessage().split("\n")[0]));
        }
    }

    /** What to work through: the list named by itemsPath, or the document itself when it is a list, or the one document. */
    private List<JsonNode> items(JsonNode spec, JsonNode body) {
        JsonNode source = body;
        if (spec.has("itemsPath") && !spec.get("itemsPath").asText().isBlank()) {
            source = mapper.resolve(spec.get("itemsPath").asText().trim(), new PayloadMapper.Scope(body, body, json.createArrayNode()));
            if (source == null) {
                throw ApiException.bad("The document has nothing at \"" + spec.get("itemsPath").asText() + "\"");
            }
        }
        List<JsonNode> out = new ArrayList<>();
        if (source.isArray()) {
            source.forEach(out::add);
        } else {
            out.add(source);
        }
        return out;
    }

    private String key(JsonNode spec, PayloadMapper.Scope scope) {
        if (!spec.has("key") || spec.get("key").asText().isBlank()) {
            return null;
        }
        String k = PayloadMapper.render(mapper.map(spec.get("key"), scope)).trim();
        if (k.isEmpty()) {
            throw ApiException.bad("The key \"" + spec.get("key").asText() + "\" came out empty for this item");
        }
        return k.length() > 150 ? k.substring(0, 150) : k;
    }

    private static boolean truthy(JsonNode v) {
        if (v == null || v.isNull() || v.isMissingNode()) {
            return false;
        }
        if (v.isBoolean()) {
            return v.asBoolean();
        }
        if (v.isString()) {
            return !v.asText().isBlank() && !v.asText().equalsIgnoreCase("false") && !v.asText().equals("0");
        }
        if (v.isNumber()) {
            return v.decimalValue().signum() != 0;
        }
        return !v.isEmpty();
    }

    private void own(long id, RequestContext c) {
        if (jdbc.sql("select count(*) from integration_connector where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
    }

    private void branchOk(Long branchId, RequestContext c) {
        if (branchId != null && jdbc.sql("select count(*) from branch where id = ? and company_id = ? and tenant_id = ?").params(branchId, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown branch");
        }
    }

    /** A stored yes or no, as the database gives it. */
    static final class Flags {
        static boolean is(Object v) {
            return v instanceof Boolean b ? b : v instanceof Number n && n.intValue() != 0;
        }
    }
}
