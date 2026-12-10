package com.telaccount.accounting.identity.application;

import com.telaccount.accounting.identity.domain.AppUser;
import com.telaccount.accounting.identity.infrastructure.AppUserRepository;
import com.telaccount.accounting.platform.security.TokenService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.InetAddress;
import java.net.URI;
import java.net.URLEncoder;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;

/**
 * Signing in with the company's own account through OpenID Connect (Microsoft Entra ID, Google Workspace, Okta and others),
 * using the authorisation code flow with PKCE. The identity provider's id token is checked for its signature, issuer,
 * audience, expiry and the one-time nonce. A person must already exist here: nobody is created by signing in.
 */
@Service
public class SsoService {
    private static final int LOGIN_MINUTES = 10, TICKET_SECONDS = 60;

    public record Config(boolean configured, boolean enabled, String issuer, String clientId, boolean hasSecret, String emailDomains,
                         boolean enforce, Instant verifiedAt) {
    }

    public record Save(String issuer, String clientId, String clientSecret, String emailDomains, boolean enabled, boolean enforce) {
    }

    /** Where the browser goes next: a ticket to swap for a session, or a message to show on the sign-in page. */
    public record Outcome(String ticket, String error) {
    }

    public record Redeemed(long userId, String forwardedFor) {
    }

    private record Found(String issuer, String clientId, String secretCipher, String emailDomains, boolean enabled, boolean enforce, java.time.LocalDateTime verifiedAt) {
    }

    private record Discovery(String authorize, String token, String jwks) {
    }

    private final JdbcClient jdbc;
    private final AppUserRepository users;
    private final ObjectMapper json;
    private final String secretKey;
    private final boolean allowInsecure;
    private final String publicUrl;
    private final SecureRandom random = new SecureRandom();
    private final com.telaccount.accounting.platform.cluster.JobLock jobs;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build();

    SsoService(JdbcClient jdbc, AppUserRepository users, ObjectMapper json, @Value("${app.secret-key:}") String secretKey,
               @Value("${app.sso.allow-insecure:false}") boolean allowInsecure, @Value("${app.public-url:}") String publicUrl,
               com.telaccount.accounting.platform.cluster.JobLock jobs) {
        this.jobs = jobs;
        this.jdbc = jdbc;
        this.users = users;
        this.json = json;
        this.secretKey = secretKey;
        this.allowInsecure = allowInsecure;
        this.publicUrl = publicUrl.endsWith("/") ? publicUrl.substring(0, publicUrl.length() - 1) : publicUrl;
    }

    public Config config(long tenantId) {
        Found f = find(tenantId);
        return f == null ? new Config(false, false, "", "", false, "", false, null)
                : new Config(true, f.enabled(), f.issuer(), f.clientId(), true, f.emailDomains().replace(",", ", "), f.enforce(),
                f.verifiedAt() == null ? null : f.verifiedAt().toInstant(java.time.ZoneOffset.UTC));
    }

    /** The address the identity provider must be told about (an allowed redirect address). */
    public String redirectUri(String requestBase) {
        return (publicUrl.isEmpty() ? requestBase : publicUrl) + "/api/public/sso/callback";
    }

    public boolean enforced(long tenantId) {
        Found f = find(tenantId);
        return f != null && f.enabled() && f.enforce();
    }

    @Transactional
    public void save(long tenantId, Save r) {
        String issuer = r.issuer().trim().replaceAll("/+$", "");
        requireAllowed(issuer);
        List<String> domains = Arrays.stream(r.emailDomains().toLowerCase(Locale.ROOT).split("[,;\\s]+")).map(String::trim).filter(d -> !d.isEmpty()).distinct().toList();
        if (domains.isEmpty() || domains.stream().anyMatch(d -> !d.matches("[a-z0-9.-]+\\.[a-z0-9-]{2,}"))) {
            throw ApiException.bad("Give the email domains your people use, for example company.co.zw");
        }
        for (String d : domains) {
            if (jdbc.sql("select count(*) from sso_provider where tenant_id <> ? and find_in_set(?, email_domains)").params(tenantId, d).query(Long.class).single() > 0) {
                throw ApiException.bad(d + " is already used by another organisation");
            }
        }
        Found old = find(tenantId);
        String secret = r.clientSecret() == null || r.clientSecret().isBlank() ? null : r.clientSecret().trim();
        if (old == null && secret == null) {
            throw ApiException.bad("Enter the client secret from your identity provider");
        }
        discover(issuer); // fails with a clear message if the address is wrong
        boolean same = old != null && old.issuer().equals(issuer) && old.clientId().equals(r.clientId().trim()) && secret == null;
        java.time.LocalDateTime verified = same ? old.verifiedAt() : null;
        if (r.enforce() && verified == null) {
            throw ApiException.bad("Sign in once with single sign-on to prove it works, then make it compulsory");
        }
        jdbc.sql("""
                        insert into sso_provider (tenant_id, enabled, issuer, client_id, secret_cipher, email_domains, enforce, verified_at, updated_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))
                        on duplicate key update enabled = values(enabled), issuer = values(issuer), client_id = values(client_id), secret_cipher = values(secret_cipher),
                          email_domains = values(email_domains), enforce = values(enforce), verified_at = values(verified_at), updated_at = values(updated_at)""")
                .params(java.util.Arrays.asList(tenantId, r.enabled(), issuer, r.clientId().trim(), secret != null ? seal(secret) : old.secretCipher(), String.join(",", domains),
                        r.enabled() && r.enforce(), verified)).update();
    }

    /** The first step: where to send the browser, for the identity provider of this email address. */
    @Transactional
    public String start(String email, String requestBase) {
        String domain = email.contains("@") ? email.substring(email.lastIndexOf('@') + 1).trim().toLowerCase(Locale.ROOT) : "";
        var row = jdbc.sql("select tenant_id, issuer, client_id from sso_provider where enabled and find_in_set(?, email_domains)").param(domain)
                .query((rs, n) -> new String[]{rs.getString(1), rs.getString(2), rs.getString(3)}).list().stream().findFirst().orElse(null);
        if (domain.isEmpty() || row == null) {
            throw ApiException.notFound();
        }
        Discovery d = discover(row[1]);
        String state = token(), nonce = token(), verifier = token();
        String redirect = redirectUri(requestBase);
        jdbc.sql("insert into sso_login (state_hash, tenant_id, nonce, verifier, redirect_uri, expires_at) values (?, ?, ?, ?, ?, utc_timestamp(6) + interval ? minute)")
                .params(TokenService.hash(state), Long.parseLong(row[0]), nonce, verifier, redirect, LOGIN_MINUTES).update();
        return d.authorize() + (d.authorize().contains("?") ? "&" : "?") + "response_type=code&scope=" + enc("openid email profile") + "&client_id=" + enc(row[2])
                + "&redirect_uri=" + enc(redirect) + "&state=" + enc(state) + "&nonce=" + enc(nonce) + "&login_hint=" + enc(email.trim())
                + "&code_challenge=" + enc(Base64.getUrlEncoder().withoutPadding().encodeToString(sha256(verifier))) + "&code_challenge_method=S256";
    }

    /** The second step: the identity provider sends the browser back with a code. Everything is checked before a ticket is given. */
    @Transactional(noRollbackFor = ApiException.class)
    public Outcome callback(String state, String code, String error, String forwardedFor) {
        if (state == null || state.isBlank()) {
            return new Outcome(null, "That sign-in link is not valid. Start again");
        }
        var login = jdbc.sql("select id, tenant_id, nonce, verifier, redirect_uri, expires_at < utc_timestamp(6) from sso_login where state_hash = ? for update").param(TokenService.hash(state))
                .query((rs, n) -> new Object[]{rs.getLong(1), rs.getLong(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getBoolean(6)}).list().stream().findFirst().orElse(null);
        if (login == null || (Boolean) login[5]) {
            return new Outcome(null, "That sign-in took too long or was already used. Start again");
        }
        jdbc.sql("delete from sso_login where id = ?").param(login[0]).update(); // each sign-in is used once
        if (error != null && !error.isBlank()) {
            return new Outcome(null, "The sign-in was not completed: " + clip(error));
        }
        long tenantId = (Long) login[1];
        Found f = find(tenantId);
        if (f == null || !f.enabled() || code == null || code.isBlank()) {
            return new Outcome(null, "Single sign-on is not available for this organisation");
        }
        try {
            Discovery d = discover(f.issuer());
            JsonNode answer = exchange(d, f, code, (String) login[3], (String) login[4]);
            Jwt id = verify(d, f, answer.path("id_token").asText(""), (String) login[2]);
            String email = id.getClaimAsString("email");
            if (email == null || !email.contains("@")) {
                email = id.getClaimAsString("preferred_username");
            }
            if (email == null || !email.contains("@") || Boolean.FALSE.equals(id.getClaim("email_verified"))) {
                return new Outcome(null, "The identity provider did not give a verified email address");
            }
            email = email.trim().toLowerCase(Locale.ROOT);
            String domain = email.substring(email.lastIndexOf('@') + 1);
            if (!Arrays.asList(f.emailDomains().split(",")).contains(domain)) {
                return new Outcome(null, "The account " + email + " is not from an email domain this organisation uses");
            }
            AppUser user = users.findByEmail(email).filter(u -> u.getTenantId().equals(tenantId) && u.isActive() && !u.isSystemOwner()).orElse(null);
            if (user == null) {
                return new Outcome(null, email + " has not been added to this organisation. Ask your administrator to add you");
            }
            jdbc.sql("update sso_provider set verified_at = coalesce(verified_at, utc_timestamp(6)) where tenant_id = ?").param(tenantId).update();
            String ticket = token();
            jdbc.sql("insert into sso_ticket (ticket_hash, user_id, forwarded_for, expires_at) values (?, ?, ?, utc_timestamp(6) + interval ? second)")
                    .params(TokenService.hash(ticket), user.getId(), forwardedFor == null ? null : clip(forwardedFor), TICKET_SECONDS).update();
            return new Outcome(ticket, null);
        } catch (ApiException e) {
            return new Outcome(null, e.getMessage());
        } catch (JwtException e) {
            return new Outcome(null, "The identity provider's answer could not be trusted. Start again");
        }
    }

    /** The browser swaps its ticket for a session, once. */
    @Transactional
    public Redeemed redeem(String ticket) {
        var row = jdbc.sql("select id, user_id, forwarded_for, expires_at < utc_timestamp(6) from sso_ticket where ticket_hash = ? for update").param(TokenService.hash(ticket))
                .query((rs, n) -> new Object[]{rs.getLong(1), rs.getLong(2), rs.getString(3), rs.getBoolean(4)}).list().stream().findFirst().orElse(null);
        if (row == null || (Boolean) row[3]) {
            throw ApiException.unauthorized("That sign-in has expired. Start again");
        }
        jdbc.sql("delete from sso_ticket where id = ?").param(row[0]).update();
        return new Redeemed((Long) row[1], (String) row[2]);
    }

    @Scheduled(fixedDelay = 3_600_000, initialDelay = 90_000)
    void sweep() {
        jobs.run("sweep-sso", java.time.Duration.ofMinutes(50), false, () -> {
            jdbc.sql("delete from sso_login where expires_at < utc_timestamp(6)").update();
            jdbc.sql("delete from sso_ticket where expires_at < utc_timestamp(6)").update();
        });
    }

    // ---- talking to the identity provider

    private Discovery discover(String issuer) {
        JsonNode doc = get(issuer + "/.well-known/openid-configuration");
        if (!issuer.equals(doc.path("issuer").asText("").replaceAll("/+$", ""))) {
            throw ApiException.bad("That address is not the identity provider it says it is");
        }
        Discovery d = new Discovery(doc.path("authorization_endpoint").asText(""), doc.path("token_endpoint").asText(""), doc.path("jwks_uri").asText(""));
        for (String url : new String[]{d.authorize(), d.token(), d.jwks()}) {
            if (url.isBlank()) {
                throw ApiException.bad("The identity provider's settings are incomplete");
            }
            requireAllowed(url);
        }
        return d;
    }

    private JsonNode exchange(Discovery d, Found f, String code, String verifier, String redirect) {
        String body = "grant_type=authorization_code&code=" + enc(code) + "&redirect_uri=" + enc(redirect) + "&client_id=" + enc(f.clientId())
                + "&client_secret=" + enc(open(f.secretCipher())) + "&code_verifier=" + enc(verifier);
        try {
            HttpResponse<String> res = http.send(HttpRequest.newBuilder(URI.create(d.token())).timeout(Duration.ofSeconds(10))
                    .header("Content-Type", "application/x-www-form-urlencoded").header("Accept", "application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                    HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() != 200) {
                throw ApiException.bad("The identity provider refused the sign-in. Check the client id and secret in the sign-in policy");
            }
            return json.readTree(res.body());
        } catch (IOException e) {
            throw ApiException.bad("The identity provider could not be reached");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ApiException.bad("The sign-in was interrupted");
        }
    }

    /** Signature (from the provider's published keys), issuer, expiry, audience and the nonce of this sign-in. */
    private Jwt verify(Discovery d, Found f, String idToken, String nonce) {
        if (idToken.isBlank()) {
            throw ApiException.bad("The identity provider did not return an id token");
        }
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withJwkSetUri(d.jwks()).jwsAlgorithm(SignatureAlgorithm.RS256).build();
        decoder.setJwtValidator(JwtValidators.createDefaultWithIssuer(f.issuer()));
        Jwt jwt = decoder.decode(idToken);
        if (jwt.getAudience() == null || !jwt.getAudience().contains(f.clientId())) {
            throw ApiException.bad("The sign-in was meant for another application");
        }
        if (!MessageDigest.isEqual(nonce.getBytes(StandardCharsets.UTF_8), String.valueOf(jwt.getClaimAsString("nonce")).getBytes(StandardCharsets.UTF_8))) {
            throw ApiException.bad("The sign-in did not match the one started here. Start again");
        }
        return jwt;
    }

    private JsonNode get(String url) {
        requireAllowed(url);
        try {
            HttpResponse<String> res = http.send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(8)).header("Accept", "application/json").GET().build(),
                    HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() != 200) {
                throw ApiException.bad("The identity provider answered " + res.statusCode() + " at " + url);
            }
            return json.readTree(res.body());
        } catch (IOException e) {
            throw ApiException.bad("The identity provider could not be reached at " + url);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ApiException.bad("The request was interrupted");
        }
    }

    /** Only public https addresses, so this cannot be used to reach machines inside the server's own network. */
    private void requireAllowed(String url) {
        URI uri;
        try {
            uri = URI.create(url);
        } catch (IllegalArgumentException e) {
            throw ApiException.bad("That is not a valid address");
        }
        if (uri.getHost() == null || uri.getUserInfo() != null || !("https".equals(uri.getScheme()) || allowInsecure && "http".equals(uri.getScheme()))) {
            throw ApiException.bad("The address must start with https://");
        }
        if (allowInsecure) {
            return;
        }
        try {
            for (InetAddress a : InetAddress.getAllByName(uri.getHost())) {
                if (a.isLoopbackAddress() || a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isAnyLocalAddress() || a.isMulticastAddress()
                        || a.getAddress().length == 16 && (a.getAddress()[0] & 0xfe) == 0xfc) {
                    throw ApiException.bad("That address is not allowed");
                }
            }
        } catch (UnknownHostException e) {
            throw ApiException.bad("The server name cannot be found");
        }
    }

    // ---- small helpers

    private Found find(long tenantId) {
        return jdbc.sql("select issuer, client_id, secret_cipher, email_domains, enabled, enforce, verified_at from sso_provider where tenant_id = ?").param(tenantId)
                .query((rs, n) -> new Found(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getBoolean(5), rs.getBoolean(6), rs.getObject(7, java.time.LocalDateTime.class))).list().stream().findFirst().orElse(null);
    }

    private String token() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }

    private static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }

    private static byte[] sha256(String s) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.US_ASCII));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String clip(String s) {
        String one = s.replaceAll("[\\r\\n]+", " ");
        return one.length() > 200 ? one.substring(0, 200) : one;
    }

    private String seal(String secret) {
        if (secretKey.length() < 24) {
            throw ApiException.bad("The server has no APP_SECRET_KEY, so the client secret cannot be stored");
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
