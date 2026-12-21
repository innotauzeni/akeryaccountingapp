package com.telaccount.accounting.bills;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * The connection to a bill-payment vending provider (the kind that sells ZESA tokens, airtime, DStv and bill payments over one HTTP
 * address with a user name and password). Two messages are used: 310000 asks who an account belongs to, U50000 buys. The provider's
 * answer "00" means done. The connection details belong to each company and are never written to the logs.
 */
@Component
class BillGateway {
    /** The company's connection details, with the password in the clear (only ever held while a call is made). */
    record Connection(String baseUrl, String username, String password, boolean demo, String demoVendor, String liveVendor, String terminalId, String aggregator, String sourceMobile) {
    }

    /** What the provider said. */
    record Reply(boolean success, String code, String narrative, String vendorReference, String transactionReference, String token, String voucher, String units, String arrears,
                 String receiptNumber, String initialBalance, String finalBalance, String customerName, String raw) {
        static Reply fail(String narrative, String code) {
            return new Reply(false, code, narrative, null, null, null, null, null, null, null, null, null, null, null);
        }
    }

    private static final SecureRandom RANDOM = new SecureRandom();
    private final JsonMapper json;

    BillGateway(JsonMapper json) {
        this.json = json;
    }

    /** Who an account belongs to, and what it owes, before money is taken. */
    Reply validate(Connection c, BillCatalog.Def service, String account, String reference, String vendorNumber) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("mti", "0200");
        body.put("vendorReference", reference);
        body.put("processingCode", "310000");
        body.put("transmissionDate", now());
        body.put("vendorNumber", vendorNumber);
        body.put("merchantName", service.merchant());
        body.put("productName", service.product());
        body.put("utilityAccount", service.airtime() ? local263(account) : account);
        return post(c, body);
    }

    Reply vend(Connection c, BillCatalog.Def service, String account, java.math.BigDecimal amount, String currency, String productName, String reference, String vendorNumber) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("mti", "0200");
        body.put("vendorReference", reference);
        body.put("processingCode", "U50000");
        body.put("vendorNumber", vendorNumber);
        body.put("transactionAmount", amount.movePointRight(2).setScale(0, java.math.RoundingMode.HALF_UP).longValueExact());
        body.put("merchantName", service.merchant());
        body.put("productName", productName == null || productName.isBlank() ? service.product() : productName);
        body.put("transmissionDate", now());
        body.put("currencyCode", currency);
        if (service.airtime()) {
            body.put("sourceMobile", c.sourceMobile() == null || c.sourceMobile().isBlank() ? local263(account) : local263(c.sourceMobile()));
            body.put("targetMobile", local263(account));
            body.put("utilityAccount", local263(account));
        } else {
            body.put("utilityAccount", account);
        }
        return post(c, body);
    }

    /** Asks the provider for its products for one merchant: also a way of checking that the user name and password work. */
    Map<String, Object> products(Connection c, String merchant) {
        String base = trim(c.baseUrl());
        if (base.toLowerCase().endsWith("/vend")) {
            base = base.substring(0, base.length() - 5);
        }
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(base + "/products/merchant/" + merchant.toUpperCase().replaceAll("[^A-Z0-9_]", "")))
                    .timeout(Duration.ofSeconds(30)).header("Authorization", basic(c)).GET().build();
            HttpResponse<String> reply = client().send(request, HttpResponse.BodyHandlers.ofString());
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("status", reply.statusCode());
            out.put("body", reply.body() == null ? "" : reply.body().length() > 20000 ? reply.body().substring(0, 20000) : reply.body());
            return out;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Map.of("status", 0, "body", "Interrupted");
        } catch (Exception e) {
            return Map.of("status", 0, "body", "Could not reach the provider (" + e.getClass().getSimpleName() + ": " + String.valueOf(e.getMessage()).replaceAll("https?://\\S+", "…") + ")");
        }
    }

    private Reply post(Connection c, Map<String, Object> body) {
        body.put("apiVersion", "02");
        if (c.terminalId() != null && !c.terminalId().isBlank()) {
            body.put("terminalID", c.terminalId());
        }
        if (c.aggregator() != null && !c.aggregator().isBlank()) {
            body.put("aggregator", c.aggregator());
        }
        // A connection that cannot be made means the message was never sent, so trying again cannot sell twice. Once it has been sent,
        // silence is different: the sale may have gone through, and that is code 68.
        for (int attempt = 1; ; attempt++) {
            try {
                HttpRequest request = HttpRequest.newBuilder(URI.create(trim(c.baseUrl()))).timeout(Duration.ofSeconds(90)).header("Content-Type", "application/json")
                        .header("Authorization", basic(c)).POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build();
                HttpResponse<String> reply = client().send(request, HttpResponse.BodyHandlers.ofString());
                return parse(reply.body() == null ? "" : reply.body());
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return Reply.fail("No answer from the provider", "68");
            } catch (java.net.http.HttpConnectTimeoutException | java.net.ConnectException e) {
                if (attempt >= 3) {
                    return Reply.fail("Could not connect to the provider. Nothing was sold", "69");
                }
            } catch (Exception e) {
                return Reply.fail("No answer from the provider", "68");
            }
        }
    }

    Reply parse(String raw) {
        try {
            JsonNode n = json.readTree(raw);
            String code = text(n, "responseCode");
            code = code == null ? "05" : code;
            boolean ok = code.equals("00");
            String narrative = first(text(n, "narrative"), text(n, "message"), text(n, "description"), text(n, "error"), text(n, "responseDescription"));
            if (!ok && (narrative == null || narrative.isBlank())) {
                narrative = switch (code) {
                    case "12" -> "Invalid transaction.";
                    case "14" -> "Invalid account, smartcard or meter number.";
                    case "25" -> "Account not found.";
                    case "51" -> "Insufficient funds with the provider.";
                    case "54" -> "Expired account.";
                    case "57", "58" -> "Not permitted for this account or terminal.";
                    case "68", "96" -> "Provider error. Try again.";
                    default -> "Declined by the provider (code " + code + ").";
                };
            }
            String token = text(n, "token"), voucher = first(text(n, "voucher"), text(n, "pin")), units = null, receipt = text(n, "receiptNumber");
            if (token != null && !token.isBlank()) {
                String[] records = token.split("#");
                String[] firstRecord = records[0].split("\\|");
                // an electricity token is a long run of digits; a TelOne-style voucher is shorter, and its first part is the voucher itself
                if (firstRecord[0].length() >= 16 && firstRecord[0].chars().allMatch(Character::isDigit)) {
                    String[] last = records[records.length - 1].split("\\|");
                    units = last.length > 1 ? last[1] : null;
                } else {
                    voucher = firstRecord[0];
                    if (firstRecord.length > 2 && (receipt == null || receipt.isBlank())) {
                        receipt = firstRecord[2];
                    }
                    token = null;
                }
            }
            return new Reply(ok, code, narrative, text(n, "vendorReference"), text(n, "transactionReference"), token, voucher, units, text(n, "arrears"), receipt,
                    text(n, "initialBalance"), text(n, "finalBalance"), first(text(n, "customerData"), text(n, "customerName"), text(n, "customer"), text(n, "accountName")), raw);
        } catch (Exception e) {
            return new Reply(false, "05", "The provider's answer could not be read", null, null, null, null, null, null, null, null, null, null, raw == null ? null : raw.length() > 500 ? raw.substring(0, 500) : raw);
        }
    }

    private static String text(JsonNode n, String name) {
        JsonNode v = n.path(name);
        if (v.isMissingNode() || v.isNull()) {
            return null;
        }
        return v.isString() ? v.asString() : v.toString();
    }

    private static String first(String... values) {
        for (String v : values) {
            if (v != null && !v.isBlank()) {
                return v;
            }
        }
        return null;
    }

    /** A reference that is new for every message, which is how the provider tells a repeat from a second sale. */
    static String reference(String prefix, String number) {
        StringBuilder sb = new StringBuilder(prefix.replaceAll("[^A-Za-z0-9]", "")).append(number.replaceAll("[^A-Za-z0-9]", ""));
        String letters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
        for (int i = 0; i < 10; i++) {
            sb.append(letters.charAt(RANDOM.nextInt(letters.length())));
        }
        return sb.toString();
    }

    static String local263(String phone) {
        String p = phone == null ? "" : phone.replaceAll("[\\s-]", "");
        if (p.startsWith("+263")) {
            return p.substring(1);
        }
        if (p.startsWith("263")) {
            return p;
        }
        return p.startsWith("0") ? "263" + p.substring(1) : p;
    }

    private static String now() {
        return LocalDateTime.now().format(DateTimeFormatter.ofPattern("MMddyyHHmmss"));
    }

    private static String trim(String url) {
        return url == null ? "" : url.trim().replaceAll("/+$", "");
    }

    private static String basic(Connection c) {
        return "Basic " + Base64.getEncoder().encodeToString((c.username() + ":" + c.password()).getBytes(StandardCharsets.UTF_8));
    }

    private static HttpClient client() {
        return HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(20)).build();
    }
}
