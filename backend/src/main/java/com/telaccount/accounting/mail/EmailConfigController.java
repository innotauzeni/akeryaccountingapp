package com.telaccount.accounting.mail;

import com.telaccount.accounting.identity.application.AccessGuard;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mail.MailException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
@RequestMapping("/api/email-config")
class EmailConfigController {
    record Request(@NotBlank @Size(max = 190) @Pattern(regexp = "[A-Za-z0-9.-]+") String host, @Min(1) @Max(65535) int port,
                   @NotBlank @Pattern(regexp = "STARTTLS|SSL|NONE") String security, @Size(max = 190) String username,
                   @Size(max = 300) String password, @NotBlank @Email @Size(max = 190) String fromAddress,
                   @Size(max = 100) String fromName, boolean notifyApprovals, boolean active) {
    }

    record Test(@NotBlank @Email String to) {
    }

    private final MailService mail;
    private final AccessGuard guard;
    private final JdbcClient jdbc;
    private final LogService logs;

    EmailConfigController(MailService mail, AccessGuard guard, JdbcClient jdbc, LogService logs) {
        this.mail = mail;
        this.guard = guard;
        this.jdbc = jdbc;
        this.logs = logs;
    }

    /** The password is never returned, only whether one is stored. */
    @GetMapping
    @PreAuthorize("hasAuthority('SET.EMAIL.VIEW')")
    Map<String, Object> get() {
        Map<String, Object> view = new HashMap<>();
        mail.config(company()).ifPresent(c -> {
            view.put("host", c.host());
            view.put("port", c.port());
            view.put("security", c.security());
            view.put("username", c.username());
            view.put("hasPassword", c.passwordCipher() != null);
            view.put("fromAddress", c.fromAddress());
            view.put("fromName", c.fromName());
            view.put("notifyApprovals", c.notifyApprovals());
            view.put("active", c.active());
        });
        return view;
    }

    @PutMapping
    @PreAuthorize("hasAuthority('SET.EMAIL.EDIT')")
    void save(@Valid @RequestBody Request r) {
        guard.requireCompanyWide();
        mail.requireAllowed(r.host(), r.port());
        var current = mail.config(company());
        String cipher = r.password() != null && !r.password().isBlank() ? mail.encrypt(r.password())
                // A stored password is only kept for the same server, so it cannot be redirected elsewhere.
                : current.filter(c -> c.host().equalsIgnoreCase(r.host())).map(MailService.Config::passwordCipher).orElse(null);
        jdbc.sql("""
                        replace into email_config (tenant_id, company_id, host, port, security, username, password_cipher,
                          from_address, from_name, notify_approvals, active, updated_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, now(6))""")
                .params(Arrays.asList(RequestContext.get().tenantId(), company(), r.host(), r.port(), r.security(),
                        r.username(), cipher, r.fromAddress(), r.fromName(), r.notifyApprovals(), r.active()))
                .update();
        logs.audit("SAVE", "EmailConfig", company(), null, Map.of("host", r.host(), "port", r.port(), "from", r.fromAddress()));
    }

    @PostMapping("/test")
    @PreAuthorize("hasAuthority('SET.EMAIL.EDIT')")
    void test(@Valid @RequestBody Test body) {
        var config = mail.config(company()).orElseThrow(() -> ApiException.bad("Save the configuration first"));
        try {
            mail.send(config, List.of(body.to()), "Test email", "Your email configuration works.");
        } catch (MailException e) {
            String why = String.valueOf(e.getMostSpecificCause().getMessage());
            throw ApiException.bad("The mail server refused it: " + (why.length() > 200 ? why.substring(0, 200) : why));
        }
    }

    private static Long company() {
        return RequestContext.get().companyId();
    }
}
