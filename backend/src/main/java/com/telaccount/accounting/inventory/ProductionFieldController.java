package com.telaccount.accounting.inventory;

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

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.*;

/**
 * Fields a company defines for itself (grade, moisture, assay, carcass weight...) on production orders, production log
 * entries and batches. The values of one record are saved together with it, through {@link #save}.
 */
@RestController
@RequestMapping("/api/production-fields")
@Transactional
class ProductionFieldController {
    record Definition(@NotBlank @Pattern(regexp = "ORDER|LOG|BATCH") String appliesTo, @NotBlank @Size(max = 80) String label,
                      @NotBlank @Pattern(regexp = "TEXT|NUMBER|DATE|LIST") String dataType, @Size(max = 500) String options,
                      Boolean required, @PositiveOrZero Integer sortOrder) {
    }

    record Change(@NotBlank @Size(max = 80) String label, @Size(max = 500) String options, Boolean required, Boolean active, @PositiveOrZero Integer sortOrder) {
    }

    record Field(long id, String appliesTo, String label, String dataType, String options, boolean required, boolean active, int sortOrder) {
    }

    private static final Map<String, String> TABLES = Map.of("ORDER", "mfg_order", "LOG", "prod_log", "BATCH", "stock_batch");

    private final JdbcClient jdbc;
    private final LogService logs;

    ProductionFieldController(JdbcClient jdbc, LogService logs) {
        this.jdbc = jdbc;
        this.logs = logs;
    }

    @GetMapping
    @PreAuthorize("hasAnyAuthority('MFG.FIELDS.VIEW', 'MFG.ORDER.VIEW', 'MFG.LOG.VIEW', 'PRD.BATCH.VIEW')")
    List<Field> list(@RequestParam(required = false) String appliesTo, @RequestParam(defaultValue = "false") boolean all) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select id, applies_to, label, data_type, options, required, active, sort_order from field_definition
                        where company_id = :company and tenant_id = :tenant and (:applies is null or applies_to = :applies) and (:all or active)
                        order by applies_to, sort_order, label""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("applies", appliesTo).param("all", all).query(Field.class).list();
    }

    @PostMapping
    @PreAuthorize("hasAuthority('MFG.FIELDS.CREATE')")
    void create(@Valid @RequestBody Definition r) {
        RequestContext c = RequestContext.get();
        String options = options(r.dataType(), r.options());
        try {
            jdbc.sql("insert into field_definition (tenant_id, company_id, applies_to, label, data_type, options, required, sort_order) values (?, ?, ?, ?, ?, ?, ?, ?)")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), r.appliesTo(), r.label().trim(), r.dataType(), options, Boolean.TRUE.equals(r.required()), r.sortOrder() == null ? 0 : r.sortOrder())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a field called " + r.label().trim() + " here");
        }
        logs.audit("CREATE", "ProductionField", r.label(), null, r);
    }

    /** The label, choices, whether it is required and whether it is still used. The kind of field cannot change once values exist. */
    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('MFG.FIELDS.EDIT')")
    void change(@PathVariable long id, @Valid @RequestBody Change r) {
        Field f = field(id);
        try {
            jdbc.sql("update field_definition set label = ?, options = ?, required = ?, active = ?, sort_order = ? where id = ?")
                    .params(Arrays.asList(r.label().trim(), options(f.dataType(), r.options()), Boolean.TRUE.equals(r.required()), !Boolean.FALSE.equals(r.active()),
                            r.sortOrder() == null ? f.sortOrder() : r.sortOrder(), id)).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a field called " + r.label().trim() + " here");
        }
        logs.audit("UPDATE", "ProductionField", id, f.label(), r);
    }

    @GetMapping("/values/{entity}/{id}")
    @PreAuthorize("hasAnyAuthority('MFG.ORDER.VIEW', 'MFG.LOG.VIEW', 'PRD.BATCH.VIEW')")
    Map<Long, String> values(@PathVariable String entity, @PathVariable long id) {
        owned(entity, id);
        Map<Long, String> out = new LinkedHashMap<>();
        jdbc.sql("select field_id, value from field_value where entity_type = ? and entity_id = ?").params(entity, id)
                .query((rs, n) -> out.put(rs.getLong(1), rs.getString(2))).list();
        return out;
    }

    /** Saves the values of one record, replacing earlier ones. Fields not active, of another kind of record or invalid are refused; required ones must be given. */
    public void save(String entity, long id, Map<Long, String> given) {
        RequestContext c = RequestContext.get();
        owned(entity, id);
        Map<Long, String> values = new LinkedHashMap<>();
        for (var e : (given == null ? Map.<Long, String>of() : given).entrySet()) {
            if (e.getValue() != null && !e.getValue().isBlank()) {
                values.put(e.getKey(), e.getValue().trim());
            }
        }
        List<Field> active = list(entity, false);
        Map<Long, Field> byId = new HashMap<>();
        active.forEach(f -> byId.put(f.id(), f));
        for (var e : values.entrySet()) {
            Field f = byId.get(e.getKey());
            if (f == null) {
                throw ApiException.bad("Unknown field");
            }
            check(f, e.getValue());
        }
        for (Field f : active) {
            if (f.required() && !values.containsKey(f.id())) {
                throw ApiException.bad(f.label() + " is required");
            }
        }
        jdbc.sql("delete from field_value where entity_type = ? and entity_id = ?").params(entity, id).update();
        values.forEach((field, value) -> jdbc.sql("insert into field_value (entity_type, entity_id, field_id, value) values (?, ?, ?, ?)").params(entity, id, field, value).update());
    }

    /** Values of many records at once, for lists and exports. */
    public Map<Long, Map<Long, String>> valuesOf(String entity, Collection<Long> ids) {
        Map<Long, Map<Long, String>> out = new HashMap<>();
        if (ids.isEmpty()) {
            return out;
        }
        jdbc.sql("select entity_id, field_id, value from field_value where entity_type = :type and entity_id in (:ids)").param("type", entity).param("ids", ids)
                .query((rs, n) -> out.computeIfAbsent(rs.getLong(1), k -> new LinkedHashMap<>()).put(rs.getLong(2), rs.getString(3))).list();
        return out;
    }

    private static void check(Field f, String value) {
        if (value.length() > 250) {
            throw ApiException.bad(f.label() + " is too long");
        }
        switch (f.dataType()) {
            case "NUMBER" -> {
                try {
                    new java.math.BigDecimal(value);
                } catch (NumberFormatException e) {
                    throw ApiException.bad(f.label() + " must be a number");
                }
            }
            case "DATE" -> {
                try {
                    LocalDate.parse(value);
                } catch (DateTimeParseException e) {
                    throw ApiException.bad(f.label() + " must be a date");
                }
            }
            case "LIST" -> {
                if (!Arrays.asList(f.options().split("\n")).contains(value)) {
                    throw ApiException.bad(f.label() + ": choose one of the listed values");
                }
            }
            default -> {
            }
        }
    }

    /** The choices of a list field, one a line. */
    private static String options(String type, String text) {
        if (!type.equals("LIST")) {
            return null;
        }
        List<String> choices = text == null ? List.of() : Arrays.stream(text.split("[\\r\\n,]+")).map(String::trim).filter(x -> !x.isEmpty()).distinct().toList();
        if (choices.isEmpty()) {
            throw ApiException.bad("Give the choices for a list, separated by commas");
        }
        return String.join("\n", choices);
    }

    private Field field(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id, applies_to, label, data_type, options, required, active, sort_order from field_definition where id = ? and company_id = ? and tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).query(Field.class).optional().orElseThrow(ApiException::notFound);
    }

    private void owned(String entity, long id) {
        String table = TABLES.get(entity);
        RequestContext c = RequestContext.get();
        if (table == null || jdbc.sql("select count(*) from " + table + " where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
    }
}
