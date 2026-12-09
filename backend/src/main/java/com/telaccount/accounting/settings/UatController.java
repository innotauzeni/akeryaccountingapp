package com.telaccount.accounting.settings;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** User acceptance testing: the client works through the test cases, records what happened and signs off. */
@RestController
@RequestMapping("/api/uat")
@Transactional
class UatController {
    record NewSession(@NotBlank @Size(max = 120) String name, @Size(max = 30) String version, @Size(max = 150) String preparedBy,
                      @NotEmpty List<String> modules) {
    }

    record Result(@NotBlank @Pattern(regexp = "UNTESTED|PASS|FAIL|NA") String result, @Size(max = 1000) String comment) {
    }

    record NewCase(@NotBlank @Size(max = 60) String module, @NotBlank @Size(max = 200) String title, @Size(max = 1000) String steps,
                   @NotBlank @Size(max = 500) String expected) {
    }

    record SignOff(@NotBlank @Size(max = 150) String clientSignatory, @NotBlank @Size(max = 150) String supplierSignatory,
                   @Size(max = 1000) String remarks) {
    }

    private record Template(String module, String code, String title, String steps, String expected) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final List<Template> library;

    UatController(JdbcClient jdbc, LogService logs) {
        this.jdbc = jdbc;
        this.logs = logs;
        try {
            this.library = new ClassPathResource("uat/cases.tsv").getContentAsString(StandardCharsets.UTF_8).lines()
                    .filter(line -> !line.isBlank()).map(line -> line.split("\t"))
                    .map(p -> new Template(p[0], p[1], p[2], p[3], p[4])).toList();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @GetMapping
    @PreAuthorize("hasAuthority('SET.UAT.VIEW')")
    Map<String, Object> sessions() {
        RequestContext c = RequestContext.get();
        return Map.of("modules", library.stream().map(Template::module).distinct().toList(), "sessions", jdbc.sql("""
                        select s.id, s.name, s.version, s.status, cast(date(s.created_at) as char) createdOn,
                          sum(k.result = 'PASS') passed, sum(k.result = 'FAIL') failed, sum(k.result = 'UNTESTED') untested, count(k.id) total
                        from uat_session s left join uat_case k on k.session_id = s.id
                        where s.company_id = ? and s.tenant_id = ? group by s.id, s.name, s.version, s.status, s.created_at order by s.id desc""")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('SET.UAT.VIEW')")
    Map<String, Object> one(@PathVariable long id) {
        return Map.of("session", session(id), "cases", jdbc.sql("""
                        select id, code, module, title, steps, expected, result, comment, tester, cast(tested_at as char) testedAt
                        from uat_case where session_id = ? order by id""").param(id).query().listOfRows());
    }

    @PostMapping
    @PreAuthorize("hasAuthority('SET.UAT.CREATE')")
    Map<String, Long> create(@Valid @RequestBody NewSession r) {
        RequestContext c = RequestContext.get();
        List<Template> chosen = library.stream().filter(t -> r.modules().contains(t.module())).toList();
        if (chosen.isEmpty()) {
            throw ApiException.bad("Choose at least one area to test");
        }
        jdbc.sql("insert into uat_session (tenant_id, company_id, name, version, prepared_by, created_at) values (?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.name().trim(), r.version(), r.preparedBy())).update();
        long id = jdbc.sql("select max(id) from uat_session where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(Long.class).single();
        chosen.forEach(t -> add(id, t.code(), t.module(), t.title(), t.steps(), t.expected()));
        logs.audit("CREATE", "UatSession", id, null, r.name());
        return Map.of("id", id);
    }

    @PostMapping("/{id}/cases")
    @PreAuthorize("hasAuthority('SET.UAT.EDIT')")
    void addCase(@PathVariable long id, @Valid @RequestBody NewCase r) {
        open(id);
        long n = jdbc.sql("select count(*) from uat_case where session_id = ? and code like 'ADD-%'").param(id).query(Long.class).single() + 1;
        add(id, "ADD-%02d".formatted(n), r.module(), r.title(), r.steps(), r.expected());
    }

    @PutMapping("/{id}/cases/{caseId}")
    @PreAuthorize("hasAuthority('SET.UAT.EDIT')")
    void record(@PathVariable long id, @PathVariable long caseId, @Valid @RequestBody Result r) {
        open(id);
        if (r.result().equals("FAIL") && (r.comment() == null || r.comment().isBlank())) {
            throw ApiException.bad("Say what went wrong");
        }
        boolean tested = !r.result().equals("UNTESTED");
        if (jdbc.sql("update uat_case set result = ?, comment = ?, tester = ?, tested_at = if(?, utc_timestamp(6), null) where id = ? and session_id = ?")
                .params(Arrays.asList(r.result(), r.comment(), tested ? RequestContext.get().actor() : null, tested, caseId, id)).update() == 0) {
            throw ApiException.notFound();
        }
    }

    /** Everything must have been looked at. Failures may remain: they are listed on the signed report. */
    @PostMapping("/{id}/sign-off")
    @PreAuthorize("hasAuthority('SET.UAT.EDIT')")
    void signOff(@PathVariable long id, @Valid @RequestBody SignOff r) {
        open(id);
        long left = jdbc.sql("select count(*) from uat_case where session_id = ? and result = 'UNTESTED'").param(id).query(Long.class).single();
        if (left > 0) {
            throw ApiException.bad(left + " test(s) have no result yet. Mark them Pass, Fail or Not applicable");
        }
        jdbc.sql("update uat_session set status = 'SIGNED', client_signatory = ?, supplier_signatory = ?, remarks = ?, signed_at = utc_timestamp(6) where id = ?")
                .params(Arrays.asList(r.clientSignatory(), r.supplierSignatory(), r.remarks(), id)).update();
        logs.audit("APPROVE", "UatSession", id, null, r);
    }

    private void add(long session, String code, String module, String title, String steps, String expected) {
        jdbc.sql("insert into uat_case (session_id, code, module, title, steps, expected) values (?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(session, code, module, title, steps, expected)).update();
    }

    private Map<String, Object> session(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select id, name, version, prepared_by preparedBy, status, client_signatory clientSignatory, supplier_signatory supplierSignatory,
                          cast(date(signed_at) as char) signedOn, remarks, cast(date(created_at) as char) createdOn
                        from uat_session where id = ? and company_id = ? and tenant_id = ?""")
                .params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private void open(long id) {
        if (!session(id).get("status").equals("OPEN")) {
            throw ApiException.bad("This session is signed off and cannot change. Start a new one to test again");
        }
    }
}
