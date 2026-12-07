package com.telaccount.accounting.mail;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.security.TokenService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;

import java.security.SecureRandom;
import java.util.*;

/**
 * Email ownership check before an organisation is created: a six digit code, valid for ten minutes, five tries.
 * Sending is limited per address and per computer so the form cannot be used to flood anyone.
 */
@RestController
public class SignupVerificationController {
    record CodeRequest(@NotBlank @Email @Size(max = 190) String email) {
    }

    record VerifyRequest(@NotBlank @Email String email, @NotBlank @Pattern(regexp = "\\d{6}") String code) {
    }

    private final JdbcClient jdbc;
    private final PlatformMailer mailer;
    private final SecureRandom random = new SecureRandom();

    SignupVerificationController(JdbcClient jdbc, PlatformMailer mailer) {
        this.jdbc = jdbc;
        this.mailer = mailer;
    }

    /** Verification applies only when the owner asked for it and there is a way to send. */
    public boolean required() {
        return mailer.defaultProvider().isPresent()
                && jdbc.sql("select option_value from platform_option where option_key = 'signup.verifyEmail'")
                .query(String.class).optional().map("true"::equals).orElse(false);
    }

    /** Throws unless this token proves the address was verified. The proof is used up. */
    public void consume(String email, String token) {
        if (!required()) {
            return;
        }
        if (token == null || jdbc.sql("delete from email_verification where email = ? and token_hash = ? and expires_at > utc_timestamp(6)")
                .params(normal(email), TokenService.hash(token)).update() == 0) {
            throw ApiException.bad("Verify your email address first");
        }
    }

    @GetMapping("/api/public/signup/requirements")
    Map<String, Boolean> requirements() {
        return Map.of("verifyEmail", required());
    }

    @PostMapping("/api/public/signup/code")
    void send(@Valid @RequestBody CodeRequest body) {
        EmailProvider provider = mailer.defaultProvider().orElseThrow(() -> ApiException.bad("Email is not set up yet"));
        String email = normal(body.email()), ip = RequestContext.get().client().ip();
        if (count("email = ? and created_at > utc_timestamp(6) - interval 60 second", email) > 0) {
            throw tooMany("Wait a minute before asking for another code");
        }
        if (count("email = ? and created_at > utc_timestamp(6) - interval 1 hour", email) >= 5
                || count("ip_address = ? and created_at > utc_timestamp(6) - interval 1 hour", ip) >= 20) {
            throw tooMany("Too many codes have been requested. Try again later");
        }
        String code = "%06d".formatted(random.nextInt(1_000_000));
        boolean registered = jdbc.sql("select count(*) from app_user where email = ?").param(email).query(Long.class).single() > 0;
        jdbc.sql("""
                        insert into email_verification (email, code_hash, ip_address, created_at, expires_at)
                        values (?, ?, ?, utc_timestamp(6), utc_timestamp(6) + interval 10 minute)""")
                .params(Arrays.asList(email, TokenService.hash(code), ip)).update();
        // The screen answers the same either way, so it cannot be used to discover who is registered.
        if (registered) {
            mailer.send(provider, null, null, email, "You already have an account",
                    "Someone tried to register with this address. You already have an account: sign in instead.",
                    PlatformMailer.html("You already have an account", "<p>Sign in with this email address instead.</p>"));
        } else {
            mailer.send(provider, null, null, email, "Your verification code: " + code,
                    "Your verification code is " + code + ". It expires in 10 minutes.",
                    PlatformMailer.html("Verify your email", "<p>Enter this code to continue:</p>"
                            + "<p style=\"font-size:34px;letter-spacing:8px;font-weight:bold;color:#0b2a66\">" + code + "</p>"
                            + "<p style=\"color:#6b7280\">It expires in 10 minutes. If you did not ask for it, ignore this email.</p>"));
        }
    }

    @PostMapping("/api/public/signup/verify")
    Map<String, String> verify(@Valid @RequestBody VerifyRequest body) {
        record Pending(Long id, String codeHash, int attempts) {
        }
        Pending p = jdbc.sql("select id, code_hash, attempts from email_verification where email = ? and expires_at > utc_timestamp(6) "
                        + "order by id desc limit 1")
                .param(normal(body.email())).query(Pending.class).optional()
                .orElseThrow(() -> ApiException.bad("The code has expired. Ask for a new one"));
        if (p.attempts() >= 5) {
            throw tooMany("Too many wrong codes. Ask for a new one");
        }
        if (!p.codeHash().equals(TokenService.hash(body.code()))) {
            jdbc.sql("update email_verification set attempts = attempts + 1 where id = ?").param(p.id()).update();
            throw ApiException.bad("That code is not right");
        }
        String token = UUID.randomUUID().toString() + UUID.randomUUID();
        jdbc.sql("update email_verification set token_hash = ?, expires_at = utc_timestamp(6) + interval 30 minute where id = ?")
                .params(TokenService.hash(token), p.id()).update();
        return Map.of("token", token);
    }

    private long count(String where, String value) {
        return jdbc.sql("select count(*) from email_verification where " + where).param(value).query(Long.class).single();
    }

    private static ApiException tooMany(String message) {
        return new ApiException(HttpStatus.TOO_MANY_REQUESTS, message);
    }

    private static String normal(String email) {
        return email.trim().toLowerCase(Locale.ROOT);
    }
}
