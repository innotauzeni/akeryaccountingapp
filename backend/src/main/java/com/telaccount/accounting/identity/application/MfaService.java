package com.telaccount.accounting.identity.application;

import com.telaccount.accounting.platform.security.TokenService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.URLEncoder;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;

/**
 * Two-step sign-in: a six-digit code from an authenticator app (RFC 6238: SHA-1, 30 seconds, six digits), or one of ten
 * single-use recovery codes. A code is accepted once; the secret is stored encrypted with the server key.
 */
@Service
public class MfaService {
    public static final String ISSUER = "Akery Accounting";
    private static final String BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    private static final String RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final int ATTEMPTS = 5, CHALLENGE_MINUTES = 5;

    private final JdbcClient jdbc;
    private final PasswordEncoder passwords;
    private final String secretKey;
    private final SecureRandom random = new SecureRandom();
    private final com.telaccount.accounting.platform.cluster.JobLock jobs;

    MfaService(JdbcClient jdbc, PasswordEncoder passwords, @Value("${app.secret-key:}") String secretKey, com.telaccount.accounting.platform.cluster.JobLock jobs) {
        this.jobs = jobs;
        this.jdbc = jdbc;
        this.passwords = passwords;
        this.secretKey = secretKey;
    }

    public record Setup(String secret, String uri) {
    }

    public boolean enabled(long userId) {
        return jdbc.sql("select count(*) from user_mfa where user_id = ? and enabled").param(userId).query(Long.class).single() > 0;
    }

    public int recoveryCodesLeft(long userId) {
        return jdbc.sql("select count(*) from user_recovery_code where user_id = ? and used_at is null").param(userId).query(Integer.class).single();
    }

    /** A new secret, not yet in use. Turning it on needs a code from the app, which proves it was set up. */
    @Transactional
    public Setup begin(long userId, String email) {
        if (enabled(userId)) {
            throw ApiException.bad("Two-step sign-in is already on. Turn it off first to set it up again");
        }
        byte[] bytes = new byte[20];
        random.nextBytes(bytes);
        String secret = encode(bytes);
        jdbc.sql("delete from user_mfa where user_id = ?").param(userId).update();
        jdbc.sql("insert into user_mfa (user_id, secret_cipher, enabled, created_at) values (?, ?, 0, utc_timestamp(6))").params(userId, seal(secret)).update();
        String label = URLEncoder.encode(ISSUER + ":" + email, StandardCharsets.UTF_8).replace("+", "%20");
        return new Setup(secret, "otpauth://totp/" + label + "?secret=" + secret + "&issuer=" + URLEncoder.encode(ISSUER, StandardCharsets.UTF_8).replace("+", "%20")
                + "&algorithm=SHA1&digits=6&period=30");
    }

    /** Turns it on after a correct code, and returns the recovery codes. They are shown once and kept only as hashes. */
    @Transactional
    public List<String> enable(long userId, String code) {
        var row = jdbc.sql("select secret_cipher, enabled from user_mfa where user_id = ? for update").param(userId)
                .query((rs, n) -> new String[]{rs.getString(1), rs.getString(2)}).list().stream().findFirst()
                .orElseThrow(() -> ApiException.bad("Start the setup first"));
        if ("1".equals(row[1])) {
            throw ApiException.bad("Two-step sign-in is already on");
        }
        long step = matchingStep(open(row[0]), digits(code), 0);
        if (step < 0) {
            throw ApiException.bad("That code is not right. Check the time on your phone and try the next code");
        }
        jdbc.sql("update user_mfa set enabled = 1, last_step = ?, enabled_at = utc_timestamp(6) where user_id = ?").params(step, userId).update();
        jdbc.sql("delete from user_recovery_code where user_id = ?").param(userId).update();
        List<String> codes = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            StringBuilder b = new StringBuilder();
            for (int k = 0; k < 10; k++) {
                b.append(RECOVERY_ALPHABET.charAt(random.nextInt(RECOVERY_ALPHABET.length())));
            }
            codes.add(b.substring(0, 5) + "-" + b.substring(5));
            jdbc.sql("insert into user_recovery_code (user_id, code_hash) values (?, ?)").params(userId, TokenService.hash(b.toString())).update();
        }
        return codes;
    }

    /** Needs the password and a current code, so a borrowed signed-in screen cannot switch it off. */
    @Transactional
    public void disable(long userId, String passwordHash, String password, String code) {
        if (!passwords.matches(password, passwordHash)) {
            throw ApiException.bad("The password is not right");
        }
        if (!verify(userId, code)) {
            throw ApiException.bad("That code is not right");
        }
        reset(userId);
    }

    /** For an administrator when a phone is lost: removes the second step so the person can sign in and set it up again. */
    @Transactional
    public void reset(long userId) {
        jdbc.sql("delete from user_mfa where user_id = ?").param(userId).update();
        jdbc.sql("delete from user_recovery_code where user_id = ?").param(userId).update();
        jdbc.sql("delete from mfa_challenge where user_id = ?").param(userId).update();
    }

    /** The step between a correct password and the code. Returns the word the browser sends back with the code. */
    @Transactional
    public String challenge(long userId) {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = HexFormat.of().formatHex(bytes);
        jdbc.sql("insert into mfa_challenge (token_hash, user_id, expires_at) values (?, ?, utc_timestamp(6) + interval ? second)")
                .params(TokenService.hash(token), userId, CHALLENGE_MINUTES * 60).update();
        return token;
    }

    /** Checks the code against the challenge. Five wrong codes void it, and the person must enter the password again. */
    @Transactional(noRollbackFor = ApiException.class)
    public long redeem(String token, String code) {
        var row = jdbc.sql("select id, user_id, attempts, expires_at < utc_timestamp(6) from mfa_challenge where token_hash = ? for update").param(TokenService.hash(token))
                .query((rs, n) -> new Object[]{rs.getLong(1), rs.getLong(2), rs.getInt(3), rs.getBoolean(4)}).list().stream().findFirst().orElse(null);
        if (row == null || (Boolean) row[3]) {
            throw ApiException.unauthorized("That sign-in has expired. Enter your password again");
        }
        long id = (Long) row[0], user = (Long) row[1];
        if ((Integer) row[2] >= ATTEMPTS) {
            jdbc.sql("delete from mfa_challenge where id = ?").param(id).update();
            throw ApiException.unauthorized("Too many wrong codes. Enter your password again");
        }
        if (!verify(user, code)) {
            jdbc.sql("update mfa_challenge set attempts = attempts + 1 where id = ?").param(id).update();
            throw ApiException.unauthorized("That code is not right");
        }
        jdbc.sql("delete from mfa_challenge where id = ?").param(id).update();
        return user;
    }

    @Scheduled(fixedDelay = 3_600_000, initialDelay = 60_000)
    void sweep() {
        jobs.run("sweep-mfa", java.time.Duration.ofMinutes(50), false, () -> jdbc.sql("delete from mfa_challenge where expires_at < utc_timestamp(6)").update());
    }

    /** An app code (once only), or a recovery code (once only). */
    private boolean verify(long userId, String code) {
        String typed = code == null ? "" : code.trim();
        var row = jdbc.sql("select secret_cipher, last_step from user_mfa where user_id = ? and enabled for update").param(userId)
                .query((rs, n) -> new Object[]{rs.getString(1), rs.getLong(2)}).list().stream().findFirst().orElse(null);
        if (row == null) {
            return false;
        }
        // Six digits is an app code. Anything else is a recovery code, which may itself hold digits.
        String compact = typed.replace(" ", "");
        if (compact.matches("\\d{6}")) {
            long step = matchingStep(open((String) row[0]), compact, (Long) row[1]);
            if (step >= 0) {
                jdbc.sql("update user_mfa set last_step = ? where user_id = ?").params(step, userId).update();
                return true;
            }
            return false;
        }
        String normal = typed.toUpperCase(Locale.ROOT).replace("-", "").replace(" ", "");
        return !normal.isEmpty() && jdbc.sql("update user_recovery_code set used_at = utc_timestamp(6) where user_id = ? and code_hash = ? and used_at is null")
                .params(userId, TokenService.hash(normal)).update() > 0;
    }

    private static String digits(String code) {
        return code == null ? "" : code.replaceAll("\\D", "");
    }

    /** The time step whose code matches, within one step either side of now and later than the last one used; else -1. */
    static long matchingStep(String secret, String digits, long after) {
        if (digits.length() != 6) {
            return -1;
        }
        long now = Instant.now().getEpochSecond() / 30;
        byte[] typed = digits.getBytes(StandardCharsets.UTF_8);
        for (long step = now - 1; step <= now + 1; step++) {
            if (step > after && MessageDigest.isEqual(typed, String.format("%06d", totp(decode(secret), step)).getBytes(StandardCharsets.UTF_8))) {
                return step;
            }
        }
        return -1;
    }

    /** RFC 4226 with the dynamic truncation, over the time step. */
    static int totp(byte[] key, long step) {
        try {
            Mac mac = Mac.getInstance("HmacSHA1");
            mac.init(new SecretKeySpec(key, "HmacSHA1"));
            byte[] hash = mac.doFinal(ByteBuffer.allocate(8).putLong(step).array());
            int offset = hash[hash.length - 1] & 0x0f;
            int binary = ((hash[offset] & 0x7f) << 24) | ((hash[offset + 1] & 0xff) << 16) | ((hash[offset + 2] & 0xff) << 8) | (hash[offset + 3] & 0xff);
            return binary % 1_000_000;
        } catch (java.security.GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    static String encode(byte[] bytes) {
        StringBuilder out = new StringBuilder();
        int buffer = 0, bits = 0;
        for (byte b : bytes) {
            buffer = (buffer << 8) | (b & 0xff);
            bits += 8;
            while (bits >= 5) {
                out.append(BASE32.charAt((buffer >> (bits - 5)) & 31));
                bits -= 5;
            }
        }
        if (bits > 0) {
            out.append(BASE32.charAt((buffer << (5 - bits)) & 31));
        }
        return out.toString();
    }

    static byte[] decode(String text) {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        int buffer = 0, bits = 0;
        for (char c : text.toCharArray()) {
            int v = BASE32.indexOf(c);
            if (v < 0) {
                continue;
            }
            buffer = (buffer << 5) | v;
            bits += 5;
            if (bits >= 8) {
                out.write((buffer >> (bits - 8)) & 0xff);
                bits -= 8;
            }
        }
        return out.toByteArray();
    }

    private String seal(String secret) {
        if (secretKey.length() < 24) {
            throw ApiException.bad("The server has no APP_SECRET_KEY, so two-step sign-in cannot be set up");
        }
        byte[] salt = new byte[8];
        random.nextBytes(salt);
        String hex = HexFormat.of().formatHex(salt);
        return hex + ":" + Encryptors.delux(secretKey, hex).encrypt(secret);
    }

    private String open(String cipher) {
        String[] parts = cipher.split(":", 2);
        return Encryptors.delux(secretKey, parts[0]).decrypt(parts[1]);
    }
}
