package com.telaccount.accounting.transport;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.text.Normalizer;
import java.util.*;

/**
 * The screens where each company keeps the choices behind its drop-down boxes: one for Fleet, one for Logistics and one for Rentals, all on the same table.
 * A choice is never deleted (records already use it): it is switched off, and then no longer offered. Its code is made from the name when it is added and stays
 * the same when the name is changed.
 */
@RestController
@RequestMapping({"/api/fleet/lists", "/api/logistics/lists", "/api/rentals/lists", "/api/school/lists", "/api/documents/lists", "/api/car-hire/lists", "/api/insurance/lists", "/api/construction/lists", "/api/farm/lists"})
@Transactional
class TransportListController {
    record Row(long id, String listKey, String list, String code, String name, int sortOrder, boolean active) {
    }

    record Request(@NotBlank String listKey, @NotBlank @Size(max = 100) String name, @PositiveOrZero @Max(100000) Integer sortOrder, Boolean active) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final TransportLists lists;

    TransportListController(JdbcClient jdbc, LogService logs, TransportLists lists) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.lists = lists;
    }

    @GetMapping("/options")
    @PreAuthorize("hasAnyAuthority('FLT.LIST.VIEW','TRN.LIST.VIEW','REN.LIST.VIEW','SCH.LIST.VIEW','DMS.LIST.VIEW','CAR.LIST.VIEW','INS.LIST.VIEW','CON.LIST.VIEW','AGR.LIST.VIEW')")
    Map<String, Object> options(HttpServletRequest http) {
        String group = group(http, "VIEW");
        return Map.of("keys", TransportLists.LISTS.stream().filter(d -> d.group().equals(group)).map(d -> Map.of("id", d.key(), "name", d.label())).toList());
    }

    @GetMapping
    @PreAuthorize("hasAnyAuthority('FLT.LIST.VIEW','TRN.LIST.VIEW','REN.LIST.VIEW','SCH.LIST.VIEW','DMS.LIST.VIEW','CAR.LIST.VIEW','INS.LIST.VIEW','CON.LIST.VIEW','AGR.LIST.VIEW')")
    PageResult<Row> list(HttpServletRequest http, @RequestParam Map<String, String> params) {
        String group = group(http, "VIEW");
        RequestContext c = RequestContext.get();
        for (TransportLists.Def d : TransportLists.LISTS) {
            if (d.group().equals(group)) {
                lists.seed(d.key());
            }
        }
        Map<String, String> labels = new HashMap<>();
        TransportLists.LISTS.forEach(d -> labels.put(d.key(), d.label()));
        List<Row> rows = jdbc.sql("select id, list_key listKey, list_key list, code, name, sort_order sortOrder, active from transport_list where company_id = ? and tenant_id = ? and group_code = ? order by list_key, sort_order, name")
                .params(c.companyId(), c.tenantId(), group).query(Row.class).list().stream()
                .map(r -> new Row(r.id(), r.listKey(), labels.getOrDefault(r.listKey(), r.listKey()), r.code(), r.name(), r.sortOrder(), r.active())).toList();
        String key = params.get("listKey");
        if (key != null && !key.isBlank()) {
            rows = rows.stream().filter(r -> r.listKey().equals(key)).toList();
        }
        return Listing.inMemory(rows, params, r -> r.list() + " " + r.name() + " " + r.code());
    }

    @PostMapping
    @PreAuthorize("hasAnyAuthority('FLT.LIST.CREATE','TRN.LIST.CREATE','REN.LIST.CREATE','SCH.LIST.CREATE','DMS.LIST.CREATE','CAR.LIST.CREATE','INS.LIST.CREATE','CON.LIST.CREATE','AGR.LIST.CREATE')")
    void add(HttpServletRequest http, @Valid @RequestBody Request r) {
        String group = group(http, "CREATE");
        TransportLists.Def d = own(r.listKey(), group);
        RequestContext c = RequestContext.get();
        lists.seed(d.key());
        String code = code(r.name());
        if (code.isEmpty()) {
            throw ApiException.bad("Give the choice a name with letters or numbers");
        }
        if (jdbc.sql("select count(*) from transport_list where company_id = ? and tenant_id = ? and list_key = ? and code = ?").params(c.companyId(), c.tenantId(), d.key(), code).query(Long.class).single() > 0) {
            throw ApiException.bad("That choice is already in the list (it may be switched off: edit it and switch it on)");
        }
        int order = r.sortOrder() != null ? r.sortOrder() : jdbc.sql("select coalesce(max(sort_order), 0) + 10 from transport_list where company_id = ? and list_key = ?").params(c.companyId(), d.key()).query(Integer.class).single();
        jdbc.sql("insert into transport_list (tenant_id, company_id, group_code, list_key, code, name, sort_order, active, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(c.tenantId(), c.companyId(), group, d.key(), code, r.name().trim(), order, !Boolean.FALSE.equals(r.active())).update();
        logs.audit("CREATE", "TransportList", d.key() + ":" + code, null, r);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAnyAuthority('FLT.LIST.EDIT','TRN.LIST.EDIT','REN.LIST.EDIT','SCH.LIST.EDIT','DMS.LIST.EDIT','CAR.LIST.EDIT','INS.LIST.EDIT','CON.LIST.EDIT','AGR.LIST.EDIT')")
    void update(HttpServletRequest http, @PathVariable long id, @Valid @RequestBody Request r) {
        String group = group(http, "EDIT");
        RequestContext c = RequestContext.get();
        int n = jdbc.sql("update transport_list set name = ?, sort_order = coalesce(?, sort_order), active = ? where id = ? and company_id = ? and tenant_id = ? and group_code = ?")
                .params(r.name().trim(), r.sortOrder(), !Boolean.FALSE.equals(r.active()), id, c.companyId(), c.tenantId(), group).update();
        if (n == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "TransportList", id, null, r);
    }

    /** Which module's lists the request is for, and whether the user may do this to them. */
    private String group(HttpServletRequest http, String action) {
        String uri = http.getRequestURI();
        String group = uri.startsWith("/api/fleet/") ? "FLEET" : uri.startsWith("/api/logistics/") ? "LOGISTICS" : uri.startsWith("/api/school/") ? "SCHOOL" : uri.startsWith("/api/documents/") ? "DMS" : uri.startsWith("/api/car-hire/") ? "CARHIRE" : uri.startsWith("/api/insurance/") ? "INSURANCE" : uri.startsWith("/api/construction/") ? "BUILDING" : uri.startsWith("/api/farm/") ? "FARMING" : "RENTAL";
        String permission = (group.equals("FLEET") ? "FLT" : group.equals("LOGISTICS") ? "TRN" : group.equals("SCHOOL") ? "SCH" : group.equals("DMS") ? "DMS" : group.equals("CARHIRE") ? "CAR" : group.equals("INSURANCE") ? "INS" : group.equals("BUILDING") ? "CON" : group.equals("FARMING") ? "AGR" : "REN") + ".LIST." + action;
        if (!RequestContext.get().permissions().contains(permission)) {
            throw ApiException.forbidden("You do not have the right to do this");
        }
        return group;
    }

    private static TransportLists.Def own(String key, String group) {
        return TransportLists.LISTS.stream().filter(d -> d.key().equals(key) && d.group().equals(group)).findFirst().orElseThrow(() -> ApiException.bad("Choose which list this belongs to"));
    }

    /** A code from a name: capitals, digits and underscores. */
    static String code(String name) {
        String plain = Normalizer.normalize(name.trim(), Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        String code = plain.toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]+", "_").replaceAll("^_+|_+$", "");
        return code.length() > 40 ? code.substring(0, 40) : code;
    }
}
