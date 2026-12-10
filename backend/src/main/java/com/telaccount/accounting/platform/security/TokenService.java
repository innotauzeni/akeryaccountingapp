package com.telaccount.accounting.platform.security;

import com.nimbusds.jose.jwk.source.ImmutableSecret;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.HexFormat;

@Component
public class TokenService {
    private final JwtEncoder encoder;
    private final JwtDecoder decoder;
    private final long minutes;
    private final SecureRandom random = new SecureRandom();

    TokenService(@Value("${app.jwt-secret}") String secret, @Value("${app.access-token-minutes}") long minutes) {
        byte[] bytes = secret.getBytes(StandardCharsets.UTF_8);
        if (secret.isBlank()) {
            // Fine for trying the system out. In use, every restart signs everyone out, and a second server cannot accept this one's sign-ins.
            org.slf4j.LoggerFactory.getLogger(TokenService.class).warn("JWT_SECRET is not set: sign-ins use a random key that is lost at every restart and is not shared between servers. Set JWT_SECRET (32+ characters) for real use");
            bytes = new byte[32];
            random.nextBytes(bytes);
        } else if (bytes.length < 32) {
            throw new IllegalStateException("JWT_SECRET must be at least 32 characters");
        }
        SecretKey key = new SecretKeySpec(bytes, "HmacSHA256");
        encoder = new NimbusJwtEncoder(new ImmutableSecret<>(key));
        decoder = NimbusJwtDecoder.withSecretKey(key).macAlgorithm(MacAlgorithm.HS256).build();
        this.minutes = minutes;
    }

    public String accessToken(Long userId, Long sessionId) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().subject(userId.toString()).claim("sid", sessionId.toString())
                .issuedAt(now).expiresAt(now.plusSeconds(minutes * 60)).build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }

    public Jwt decode(String token) {
        return decoder.decode(token);
    }

    public String newRefreshToken() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }

    public static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
