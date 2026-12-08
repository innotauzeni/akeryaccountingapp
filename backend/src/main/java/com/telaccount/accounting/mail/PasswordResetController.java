package com.telaccount.accounting.mail;

import com.telaccount.accounting.identity.application.PasswordService;
import com.telaccount.accounting.identity.domain.AppUser;
import com.telaccount.accounting.identity.infrastructure.AppUserRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.security.TokenService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;

import java.security.SecureRandom;
import java.util.*;

/**
 * "Forgot password": a six digit code by email, good for fifteen minutes and five tries. The answers never say whether
 * an address has an account. The system owner is left out: that account is recovered on the server.
 */
@RestController
@RequestMapping("/api/public/password")
class PasswordResetController {
    record Forgot(@NotBlank @Email @Size(max = 190) String email) {
    }

    record Reset(@NotBlank @Email String email, @NotBlank @Pattern(regexp = "\\d{6}") String code, @NotBlank String password) {
    }

    private final JdbcClient jdbc;
    private final PlatformMailer mailer;
    private final AppUserRepository users;
    private final PasswordService passwords;
    private final LogService logs;
    private final TaskExecutor executor;
    private final SecureRandom random = new SecureRandom();

    PasswordResetController(JdbcClient jdbc, PlatformMailer mailer, AppUserRepository users, PasswordService passwords, LogService logs,
                            @Qualifier("applicationTaskExecutor") TaskExecutor executor) {
        this.jdbc = jdbc;
        this.mailer = mailer;
        this.users = users;
        this.passwords = passwords;
        this.logs = logs;
        this.executor = executor;
    }

    @GetMapping("/available")
    Map<String, Boolean> available() {
        return Map.of("byEmail", mailer.defaultProvider().isPresent());
    }

    @PostMapping("/forgot")
    void forgot(@Valid @RequestBody Forgot body) {
        EmailProvider provider = mailer.defaultProvider()
                .orElseThrow(() -> ApiException.bad("Password reset by email is not set up. Ask your administrator to set a new password"));
        String email = body.email().trim().toLowerCase(Locale.ROOT), ip = RequestContext.get().client().ip();
        if (count("email = ? and created_at > utc_timestamp(6) - interval 60 second", email) > 0) {
            throw tooMany("Wait a minute before asking for another code");
        }
        if (count("email = ? and created_at > utc_timestamp(6) - interval 1 hour", email) >= 5
                || count("ip_address = ? and created_at > utc_timestamp(6) - interval 1 hour", ip) >= 20) {
            throw tooMany("Too many codes have been requested. Try again later");
        }
        AppUser user = users.findByEmail(email).filter(u -> u.isActive() && !u.isSystemOwner()).orElse(null);
        String code = "%06d".formatted(random.nextInt(1_000_000));
        jdbc.sql("""
                        insert into password_reset (email, user_id, code_hash, ip_address, created_at, expires_at)
                        values (?, ?, ?, ?, utc_timestamp(6), utc_timestamp(6) + interval 15 minute)""")
                .params(Arrays.asList(email, user == null ? null : user.getId(), TokenService.hash(code), ip)).update();
        if (user != null) {
            // Sent in the background, so the reply takes the same time whether or not the account exists.
            executor.execute(() -> {
                try {
                    mailer.send(provider, null, null, email, "Your password reset code: " + code,
                            "Your password reset code is " + code + ". It expires in 15 minutes. If you did not ask for it, ignore this email.",
                            PlatformMailer.html("Reset your password", "<p>Enter this code to choose a new password:</p>"
                                    + "<p style=\"font-size:34px;letter-spacing:8px;font-weight:bold;color:#0b2a66\">" + code + "</p>"
                                    + "<p style=\"color:#6b7280\">It expires in 15 minutes. If you did not ask for it, ignore this email: your password has not changed.</p>"));
                } catch (RuntimeException e) {
                    logs.serverError(e, "password reset email");
                }
            });
        }
    }

    @PostMapping("/reset")
    void reset(@Valid @RequestBody Reset body) {
        record Pending(long id, Long userId, String codeHash, int attempts) {
        }
        Pending p = jdbc.sql("""
                        select id, user_id, code_hash, attempts from password_reset
                        where email = ? and not used and expires_at > utc_timestamp(6) order by id desc limit 1""")
                .param(body.email().trim().toLowerCase(Locale.ROOT))
                .query((rs, i) -> new Pending(rs.getLong(1), rs.getObject(2, Long.class), rs.getString(3), rs.getInt(4)))
                .optional().orElseThrow(() -> ApiException.bad("That code is not right or has expired"));
        // Counting the try first means five really is the limit, even when guesses arrive together.
        if (jdbc.sql("update password_reset set attempts = attempts + 1 where id = ? and attempts < 5").param(p.id()).update() == 0) {
            throw tooMany("Too many wrong codes. Ask for a new one");
        }
        if (p.userId() == null || !p.codeHash().equals(TokenService.hash(body.code()))) {
            throw ApiException.bad("That code is not right or has expired");
        }
        AppUser user = users.findById(p.userId()).filter(u -> u.isActive() && !u.isSystemOwner())
                .orElseThrow(() -> ApiException.bad("That code is not right or has expired"));
        passwords.hash(body.password()); // refuse a weak password before the code is used up
        if (jdbc.sql("update password_reset set used = true where id = ? and not used").param(p.id()).update() == 0) {
            throw ApiException.bad("That code has already been used");
        }
        RequestContext.set(new RequestContext(user.getTenantId(), user.getId(), user.getEmail(), null, null, null, false,
                Set.of(), RequestContext.get().client(), false, false, null));
        // Also unlocks the account and signs it out everywhere.
        passwords.set(user, body.password(), null);
        logs.audit("RESET_PASSWORD", "User", user.getId(), null, null);
    }

    private long count(String where, String value) {
        return jdbc.sql("select count(*) from password_reset where " + where).param(value).query(Long.class).single();
    }

    private static ApiException tooMany(String message) {
        return new ApiException(HttpStatus.TOO_MANY_REQUESTS, message);
    }
}
