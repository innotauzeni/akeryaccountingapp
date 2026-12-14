package com.telaccount.accounting.crm;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;

/** Secrets that live in an address (a form's, or the one for incoming email). Only a fingerprint is stored; the secret itself is shown once. */
final class CrmTokens {
    private static final SecureRandom RANDOM = new SecureRandom();

    private CrmTokens() {
    }

    static String create() {
        byte[] bytes = new byte[24];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    static String prefix(String token) {
        return token.substring(0, 6);
    }

    /** Text that came in from outside: no control characters, no more than max long. */
    static String clean(String value, int max) {
        if (value == null) {
            return null;
        }
        String v = value.replaceAll("[\\p{Cntrl}&&[^\\n\\t]]", " ").replace("\r", "").trim();
        return v.length() <= max ? v : v.substring(0, max).trim();
    }
}
