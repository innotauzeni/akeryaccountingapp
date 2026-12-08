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
    static final Set<String> TYPES = Set.of("*", "invoice", "proforma", "quotation", "sales-order", "delivery-note", "credit-note",
            "purchase-order", "purchase-receipt", "purchase-invoice", "debit-note", "receipt", "transfer-note", "payslip",
            "loan-schedule", "statement");

    record Save(@NotBlank @Size(max = 80) String name, @NotBlank String documentType, boolean isDefault, @NotNull Map<String, Object> spec) {
    }

    record View(long id, String name, String documentType, boolean isDefault, Object spec) {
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

    /** What printing needs, so open to anyone signed in: the default design per document type. */
    @GetMapping("/active")
    Map<String, Object> active() {
        Map<String, Object> out = new HashMap<>();
        views("and is_default").forEach(v -> out.put(v.documentType(), v.spec()));
        return out;
    }

    @PostMapping
    @PreAuthorize("hasAuthority('SET.TEMPLATE.CREATE')")
    @Transactional
    Map<String, Long> create(@Valid @RequestBody Save body) {
        check(body);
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

    /** One default for each document type. */
    private void makeDefault(long id, Save body) {
        RequestContext c = RequestContext.get();
        if (body.isDefault()) {
            jdbc.sql("update document_template set is_default = (id = ?) where company_id = ? and tenant_id = ? and document_type = ?")
                    .params(id, c.companyId(), c.tenantId(), body.documentType()).update();
        } else {
            jdbc.sql("update document_template set is_default = false where id = ?").param(id).update();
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
        return jdbc.sql("select id, name, document_type, is_default, spec from document_template where company_id = ? and tenant_id = ? " + rest)
                .params(c.companyId(), c.tenantId())
                .query((rs, i) -> new View(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getBoolean(4), json.readValue(rs.getString(5), Object.class)))
                .list();
    }
}
