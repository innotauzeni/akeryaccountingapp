package com.telaccount.accounting.template;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.json.JsonMapper;

import java.util.*;

/** Print designs of the company. The default one for a document type is used wherever that document is printed. */
@RestController
@RequestMapping("/api/document-templates")
class TemplateController {
    static final Set<String> TYPES = Set.of("*", "invoice", "proforma", "quotation", "sales-order", "delivery-note", "credit-note", "customer-debit-note", "till-receipt",
            "purchase-order", "purchase-receipt", "purchase-invoice", "debit-note", "receipt", "transfer-note", "payslip",
            "loan-schedule", "statement");

    record Save(@NotBlank @Size(max = 80) String name, @NotBlank String documentType, boolean isDefault, Boolean shared, @NotNull Map<String, Object> spec) {
        boolean everywhere() {
            return Boolean.TRUE.equals(shared);
        }
    }

    record View(long id, String name, String documentType, boolean isDefault, boolean shared, Object spec) {
    }

    private final JdbcClient jdbc;
    private final JsonMapper json;
    private final LogService logs;

    TemplateController(JdbcClient jdbc, JsonMapper json, LogService logs) {
        this.jdbc = jdbc;
        this.json = json;
        this.logs = logs;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('SET.TEMPLATE.VIEW')")
    List<View> list() {
        return views("order by name");
    }

    /**
     * What printing needs, so open to anyone signed in: the design per document type. The company's own defaults win over
     * those shared by the organisation, which win over the platform's. A layer with a design for "all documents"
     * replaces everything below it.
     */
    @GetMapping("/active")
    Map<String, Object> active() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new HashMap<>();
        layer(out, "t.shared and o.platform", List.of());
        layer(out, "t.shared and t.tenant_id = ?", List.of(c.tenantId()));
        layer(out, "t.company_id = ? and t.tenant_id = ?", Arrays.asList(c.companyId(), c.tenantId()));
        return out;
    }

    private void layer(Map<String, Object> out, String where, List<?> params) {
        Map<String, Object> found = new LinkedHashMap<>();
        jdbc.sql("select t.document_type, t.spec from document_template t join tenant o on o.id = t.tenant_id "
                        + "where t.is_default and " + where + " order by t.updated_at")
                .params(params).query(rs -> {
                    found.put(rs.getString(1), json.readValue(rs.getString(2), Object.class));
                });
        if (found.containsKey("*")) {
            out.clear();
        }
        out.putAll(found);
    }

    @PostMapping
    @PreAuthorize("hasAuthority('SET.TEMPLATE.CREATE')")
    @Transactional
    Map<String, Long> create(@Valid @RequestBody Save body) {
        check(body);
        checkShared(body);
        RequestContext c = RequestContext.get();
        try {
            jdbc.sql("insert into document_template (tenant_id, company_id, name, document_type, spec, updated_by, updated_at) "
                            + "values (?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(c.tenantId(), c.companyId(), body.name().trim(), body.documentType(), spec(body), c.actor()).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a design with that name");
        }
        long id = jdbc.sql("select id from document_template where company_id = ? and tenant_id = ? and name = ?")
                .params(c.companyId(), c.tenantId(), body.name().trim()).query(Long.class).single();
        makeDefault(id, body);
        logs.audit("CREATE", "DocumentTemplate", id, null, body.name());
        return Map.of("id", id);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('SET.TEMPLATE.EDIT')")
    @Transactional
    void update(@PathVariable long id, @Valid @RequestBody Save body) {
        check(body);
        checkShared(body);
        RequestContext c = RequestContext.get();
        try {
            if (jdbc.sql("update document_template set name = ?, document_type = ?, spec = ?, updated_by = ?, updated_at = utc_timestamp(6) "
                            + "where id = ? and company_id = ? and tenant_id = ?")
                    .params(body.name().trim(), body.documentType(), spec(body), c.actor(), id, c.companyId(), c.tenantId()).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a design with that name");
        }
        makeDefault(id, body);
        logs.audit("UPDATE", "DocumentTemplate", id, null, body.name());
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('SET.TEMPLATE.DELETE')")
    void delete(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("delete from document_template where id = ? and company_id = ? and tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("DELETE", "DocumentTemplate", id, null, null);
    }

    /** One default for each document type, and one shared default across the organisation. */
    private void makeDefault(long id, Save body) {
        RequestContext c = RequestContext.get();
        jdbc.sql("update document_template set shared = ?, is_default = ? where id = ?").params(body.everywhere(), body.isDefault(), id).update();
        if (body.isDefault()) {
            jdbc.sql("update document_template set is_default = false where id <> ? and tenant_id = ? and document_type = ? "
                            + "and (company_id = ? or (shared and ?))")
                    .params(id, c.tenantId(), body.documentType(), c.companyId(), body.everywhere()).update();
        }
    }

    /** Changing what other companies print needs the run of all of them. */
    private void checkShared(Save body) {
        RequestContext c = RequestContext.get();
        if (body.everywhere() && !c.owner() && jdbc.sql("select count(*) from company k where k.tenant_id = ? and not k.is_deleted "
                        + "and not exists (select 1 from user_branch_access a where a.company_id = k.id and a.user_id = ? and a.branch_id is null)")
                .params(c.tenantId(), c.userId()).query(Long.class).single() > 0) {
            throw ApiException.forbidden("Sharing with all companies needs access to every company. Untick it to save for this company only");
        }
    }

    private static void check(Save body) {
        if (!TYPES.contains(body.documentType())) {
            throw ApiException.bad("Unknown document type");
        }
        if (!RequestContext.get().companyWide()) {
            throw ApiException.forbidden("This needs access to all branches of the company");
        }
    }

    private String spec(Save body) {
        String text = json.writeValueAsString(TemplateSpec.clean(body.spec()));
        if (text.length() > 2_000_000) {
            throw ApiException.bad("The design is too large. Use smaller pictures");
        }
        return text;
    }

    private List<View> views(String rest) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id, name, document_type, is_default, shared, spec from document_template where company_id = ? and tenant_id = ? " + rest)
                .params(c.companyId(), c.tenantId())
                .query((rs, i) -> new View(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getBoolean(4), rs.getBoolean(5), json.readValue(rs.getString(6), Object.class)))
                .list();
    }
}
