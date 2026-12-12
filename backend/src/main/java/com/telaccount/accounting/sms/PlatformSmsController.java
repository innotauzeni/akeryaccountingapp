package com.telaccount.accounting.sms;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/** The system owner: connects SMS gateways, then sells prepaid credits to organisations. */
@RestController
class PlatformSmsController {
    record ProviderRequest(@NotBlank @Size(max = 80) String name, @NotBlank String providerType, @Size(max = 20) String senderId,
                           @NotNull @PositiveOrZero BigDecimal costPerSms, @NotNull Map<String, String> values, boolean defaultProvider, boolean active) {
    }

    record Test(@NotBlank @Size(max = 25) String to, @Size(max = 300) String text) {
    }

    record Change(boolean enabled, Long providerId, long credits, @PositiveOrZero BigDecimal price, @Size(max = 3) String currency, @Size(max = 200) String note,
                  @PositiveOrZero BigDecimal pricePerSms, @Size(max = 20) String senderId, Boolean invoice) {
    }

    record Options(@PositiveOrZero BigDecimal defaultPrice) {
    }

    private final JdbcClient jdbc;
    private final SmsGateway gateway;
    private final SmsService sms;
    private final TransactionTemplate transaction;
    private final ObjectMapper json;
    private final LogService logs;

    PlatformSmsController(JdbcClient jdbc, SmsGateway gateway, SmsService sms, TransactionTemplate transaction, ObjectMapper json, LogService logs) {
        this.jdbc = jdbc;
        this.gateway = gateway;
        this.sms = sms;
        this.transaction = transaction;
        this.json = json;
        this.logs = logs;
    }

    private static void owner() {
        if (!RequestContext.get().owner()) {
            throw ApiException.forbidden("Only the system owner can do this");
        }
    }

    // ---- gateways

    @GetMapping("/api/platform/sms")
    @PreAuthorize("hasAuthority('PLT.SMS.VIEW')")
    Map<String, Object> view() {
        owner();
        List<Map<String, Object>> providers = new ArrayList<>();
        for (var row : jdbc.sql("select id, name, provider_type, sender_id, settings, secrets_cipher, cost_per_sms, default_provider, active from sms_provider order by name").query().listOfRows()) {
            SmsProviderType type = SmsProviderType.valueOf((String) row.get("provider_type"));
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", row.get("id"));
            m.put("name", row.get("name"));
            m.put("providerType", type.name());
            m.put("typeLabel", type.label);
            m.put("senderId", row.get("sender_id"));
            m.put("costPerSms", row.get("cost_per_sms"));
            m.put("settings", gateway.settingsOf((String) row.get("settings")));
            m.put("storedSecrets", gateway.secretsOf((String) row.get("secrets_cipher")).keySet());
            m.put("defaultProvider", truth(row.get("default_provider")));
            m.put("active", truth(row.get("active")));
            providers.add(m);
        }
        return Map.of("types", Arrays.stream(SmsProviderType.values()).map(t -> Map.of("id", t.name(), "label", t.label, "fields", t.fields)).toList(), "providers", providers,
                "defaultPrice", jdbc.sql("select option_value from platform_option where option_key = 'sms.defaultPrice'").query(String.class).optional().orElse(""));
    }

    @PostMapping("/api/platform/sms")
    @PreAuthorize("hasAuthority('PLT.SMS.EDIT')")
    @Transactional
    void create(@Valid @RequestBody ProviderRequest r) {
        save(null, r);
    }

    @PutMapping("/api/platform/sms/{id}")
    @PreAuthorize("hasAuthority('PLT.SMS.EDIT')")
    @Transactional
    void update(@PathVariable long id, @Valid @RequestBody ProviderRequest r) {
        save(id, r);
    }

    @DeleteMapping("/api/platform/sms/{id}")
    @PreAuthorize("hasAuthority('PLT.SMS.EDIT')")
    @Transactional
    void delete(@PathVariable long id) {
        owner();
        if (jdbc.sql("select count(*) from sms_message where provider_id = ?").param(id).query(Long.class).single() > 0) {
            throw ApiException.bad("Messages were sent through this gateway, so it cannot be deleted. Switch it off instead");
        }
        jdbc.sql("update tenant_sms set provider_id = null where provider_id = ?").param(id).update();
        if (jdbc.sql("delete from sms_provider where id = ?").param(id).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("DELETE", "SmsProvider", id, null, null);
    }

    /** Sends a real message through the gateway as saved, and says what it answered. No organisation's credits are used. */
    @PostMapping("/api/platform/sms/{id}/test")
    @PreAuthorize("hasAuthority('PLT.SMS.EDIT')")
    Map<String, Object> test(@PathVariable long id, @Valid @RequestBody Test body) {
        owner();
        SmsGateway.Provider p = gateway.provider(id);
        String number = SmsService.normalise(body.to(), "263");
        if (number == null) {
            throw ApiException.bad("That is not a usable mobile number");
        }
        try {
            SmsGateway.Sent sent = gateway.send(p, number, body.text() == null || body.text().isBlank() ? "This is a test message from your SMS gateway." : body.text(), null);
            return Map.of("ok", true, "reference", sent.reference(), "balance", Objects.toString(gateway.balance(p), ""));
        } catch (SmsGateway.Refused e) {
            return Map.of("ok", false, "message", e.getMessage());
        }
    }

    private void save(Long id, ProviderRequest r) {
        owner();
        SmsProviderType type;
        try {
            type = SmsProviderType.valueOf(r.providerType());
        } catch (IllegalArgumentException e) {
            throw ApiException.bad("Unknown gateway type");
        }
        Map<String, String> plain = new LinkedHashMap<>(), secret = new HashMap<>();
        String oldType = null, oldCipher = null;
        if (id != null) {
            var old = jdbc.sql("select provider_type, secrets_cipher from sms_provider where id = ?").param(id).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
            oldType = (String) old.get("provider_type");
            oldCipher = (String) old.get("secrets_cipher");
        }
        // A stored key is kept only while the gateway type stays the same.
        Map<String, String> kept = type.name().equals(oldType) ? gateway.secretsOf(oldCipher) : new HashMap<>();
        for (SmsProviderType.Field f : type.fields) {
            String value = r.values().get(f.key());
            if (f.secret()) {
                if (value != null && !value.isBlank()) {
                    secret.put(f.key(), value.trim());
                } else if (kept.containsKey(f.key())) {
                    secret.put(f.key(), kept.get(f.key()));
                } else {
                    throw ApiException.bad(f.label() + " is needed");
                }
            } else if (value != null && !value.isBlank()) {
                plain.put(f.key(), value.trim());
            } else if (f.value() != null) {
                plain.put(f.key(), f.value());
            }
        }
        for (SmsProviderType.Field f : type.fields) {
            boolean optional = Set.of("messagingServiceSid", "successContains", "headerName", "contentType", "environment", "body").contains(f.key());
            if (!f.secret() && !optional && (plain.get(f.key()) == null || plain.get(f.key()).isBlank())) {
                throw ApiException.bad(f.label() + " is needed");
            }
        }
        boolean secretsNeeded = !secret.isEmpty();
        String settings = json.writeValueAsString(plain), cipher = secretsNeeded ? gateway.encrypt(secret) : null;
        if (r.defaultProvider()) {
            jdbc.sql("update sms_provider set default_provider = false").update();
        }
        if (id == null) {
            jdbc.sql("insert into sms_provider (name, provider_type, sender_id, settings, secrets_cipher, cost_per_sms, default_provider, active, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(Arrays.asList(r.name(), type.name(), blank(r.senderId()), settings, cipher, r.costPerSms(), r.defaultProvider(), r.active())).update();
        } else {
            jdbc.sql("update sms_provider set name = ?, provider_type = ?, sender_id = ?, settings = ?, secrets_cipher = ?, cost_per_sms = ?, default_provider = ?, active = ? where id = ?")
                    .params(Arrays.asList(r.name(), type.name(), blank(r.senderId()), settings, cipher, r.costPerSms(), r.defaultProvider(), r.active(), id)).update();
        }
        logs.audit("SAVE", "SmsProvider", id, null, Map.of("name", r.name(), "type", type.name()));
    }

    // ---- selling credits

    @GetMapping("/api/platform/sms-credits")
    @PreAuthorize("hasAuthority('PLT.SMSRESELL.VIEW')")
    List<Map<String, Object>> accounts() {
        owner();
        return jdbc.sql("""
                        select t.id tenantId, t.name organisation, coalesce(s.enabled, false) enabled, s.provider_id providerId, coalesce(s.balance, 0) balance,
                               s.price_per_sms pricePerSms, s.sender_id senderId,
                               (select coalesce(sum(m.segments), 0) from sms_message m where m.tenant_id = t.id and m.status in ('SENT', 'DELIVERED')) sent,
                               (select coalesce(sum(m.segments), 0) from sms_message m where m.tenant_id = t.id and m.status = 'DELIVERED') delivered,
                               (select count(*) from sms_message m where m.tenant_id = t.id and m.status = 'FAILED') failed
                        from tenant t left join tenant_sms s on s.tenant_id = t.id where not t.platform order by t.name""").query().listOfRows();
    }

    @GetMapping("/api/platform/sms-credits/{tenantId}/history")
    @PreAuthorize("hasAuthority('PLT.SMSRESELL.VIEW')")
    List<Map<String, Object>> history(@PathVariable long tenantId) {
        owner();
        return jdbc.sql("select change_amount `change`, price, currency, note, created_by `by`, cast(created_at as char) `at` from sms_credit where tenant_id = ? order by id desc limit 100")
                .param(tenantId).query().listOfRows();
    }

    /** What has been sold, what it earned, what was sent, and what the gateways charged for it. */
    @GetMapping("/api/platform/sms-credits/summary")
    @PreAuthorize("hasAuthority('PLT.SMSRESELL.VIEW')")
    Map<String, Object> summary() {
        owner();
        var sold = jdbc.sql("select coalesce(sum(case when change_amount > 0 then change_amount else 0 end), 0) credits, coalesce(sum(price), 0) revenue from sms_credit where price is not null")
                .query().listOfRows().getFirst();
        var used = jdbc.sql("""
                        select coalesce(sum(m.segments), 0) segments, coalesce(sum(m.segments * p.cost_per_sms), 0) cost from sms_message m left join sms_provider p on p.id = m.provider_id
                        where m.status in ('SENT', 'DELIVERED')""").query().listOfRows().getFirst();
        return Map.of("creditsSold", sold.get("credits"), "revenue", sold.get("revenue"), "segmentsSent", used.get("segments"), "gatewayCost", used.get("cost"));
    }

    @PutMapping("/api/platform/sms-credits/options")
    @PreAuthorize("hasAuthority('PLT.SMSRESELL.EDIT')")
    void options(@Valid @RequestBody Options body) {
        owner();
        jdbc.sql("replace into platform_option (option_key, option_value) values ('sms.defaultPrice', ?)").param(body.defaultPrice() == null ? "" : body.defaultPrice().toPlainString()).update();
        logs.audit("SAVE", "PlatformOption", "sms.defaultPrice", null, body);
    }

    @PutMapping("/api/platform/sms-credits/{tenantId}")
    @PreAuthorize("hasAuthority('PLT.SMSRESELL.EDIT')")
    void change(@PathVariable long tenantId, @Valid @RequestBody Change r) {
        owner();
        if (jdbc.sql("select count(*) from tenant where id = ? and not platform").param(tenantId).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
        if (r.providerId() != null && jdbc.sql("select count(*) from sms_provider where id = ?").param(r.providerId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown gateway");
        }
        transaction.executeWithoutResult(tx -> {
            jdbc.sql("insert ignore into tenant_sms (tenant_id) values (?)").param(tenantId).update();
            if (jdbc.sql("update tenant_sms set enabled = ?, provider_id = ?, balance = balance + ?, price_per_sms = coalesce(?, price_per_sms), sender_id = nullif(coalesce(?, sender_id), '') where tenant_id = ? and balance + ? >= 0")
                    // a price or sender name that is left out stays as it was; an empty sender name clears it
                    .params(Arrays.asList(r.enabled(), r.providerId(), r.credits(), r.pricePerSms(), r.senderId() == null ? null : r.senderId().trim(), tenantId, r.credits())).update() == 0) {
                throw ApiException.bad("You cannot take away more credits than they have");
            }
            if (r.credits() != 0) {
                sms.ledger(tenantId, r.credits(), r.price(), r.currency(), r.note(), RequestContext.get().actor());
            }
            if (Boolean.TRUE.equals(r.invoice()) && r.credits() > 0 && r.price() != null && r.price().signum() > 0) {
                LocalDate today = LocalDate.now();
                jdbc.sql("insert into billing_invoice (tenant_id, kind, period, description, amount, issued_on, due_on, created_at) values (?, 'SMS', null, ?, ?, ?, ?, utc_timestamp(6))")
                        .params(tenantId, "SMS credits: " + r.credits(), r.price(), today, today.plusDays(14)).update();
                long id = jdbc.sql("select max(id) from billing_invoice where tenant_id = ?").param(tenantId).query(Long.class).single();
                jdbc.sql("update billing_invoice set number = ? where id = ?").params("AK-" + today.getYear() + String.format("%02d", today.getMonthValue()) + "-" + String.format("%05d", id), id).update();
            }
        });
        logs.audit("SAVE", "SmsCredits", tenantId, null, r);
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static boolean truth(Object v) {
        return v instanceof Boolean b ? b : v instanceof Number n && n.intValue() != 0;
    }
}
