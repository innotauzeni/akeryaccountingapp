package com.telaccount.accounting.mail;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.ObjectMapper;

import java.util.*;

/** System owner: the platform's email senders. Keys are stored encrypted and never returned. */
@RestController
@RequestMapping("/api/platform/email")
@Transactional
class EmailProviderController {
    record TypeView(String id, String label, List<ProviderType.Field> fields) {
    }

    record ProviderView(Long id, String name, String providerType, String typeLabel, String fromAddress, String fromName,
                        Map<String, String> settings, Set<String> storedSecrets, boolean defaultSender, boolean active) {
    }

    record ProviderRequest(@NotBlank @Size(max = 80) String name, @NotBlank String providerType,
                           @NotBlank @Email @Size(max = 190) String fromAddress, @Size(max = 100) String fromName,
                           @NotNull Map<String, String> values, boolean defaultSender, boolean active) {
    }

    record Test(@NotBlank @Email String to) {
    }

    record Options(boolean verifyEmail) {
    }

    private final EmailProviderRepository providers;
    private final PlatformMailer mailer;
    private final JdbcClient jdbc;
    private final ObjectMapper json;
    private final LogService logs;

    EmailProviderController(EmailProviderRepository providers, PlatformMailer mailer, JdbcClient jdbc, ObjectMapper json,
                            LogService logs) {
        this.providers = providers;
        this.mailer = mailer;
        this.jdbc = jdbc;
        this.json = json;
        this.logs = logs;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('PLT.EMAIL.VIEW')")
    public Map<String, Object> view() {
        requireOwner();
        return Map.of(
                "types", Arrays.stream(ProviderType.values()).map(t -> new TypeView(t.name(), t.label, t.fields)).toList(),
                "providers", providers.findAllByOrderByName().stream().map(p -> new ProviderView(p.getId(), p.getName(),
                        p.getProviderType(), ProviderType.valueOf(p.getProviderType()).label, p.getFromAddress(), p.getFromName(),
                        mailer.settings(p), mailer.secrets(p).keySet(), p.isDefaultSender(), p.isActive())).toList(),
                "verifyEmail", jdbc.sql("select option_value from platform_option where option_key = 'signup.verifyEmail'")
                        .query(String.class).optional().map("true"::equals).orElse(false));
    }

    @PostMapping
    @PreAuthorize("hasAuthority('PLT.EMAIL.EDIT')")
    public void create(@Valid @RequestBody ProviderRequest r) {
        save(new EmailProvider(), r);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('PLT.EMAIL.EDIT')")
    public void update(@PathVariable long id, @Valid @RequestBody ProviderRequest r) {
        save(providers.findById(id).orElseThrow(ApiException::notFound), r);
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('PLT.EMAIL.EDIT')")
    public void delete(@PathVariable long id) {
        requireOwner();
        EmailProvider p = providers.findById(id).orElseThrow(ApiException::notFound);
        jdbc.sql("update tenant_email set provider_id = null where provider_id = ?").param(id).update();
        p.setDefaultSender(false);
        p.softDelete();
        logs.audit("DELETE", "EmailProvider", id, null, Map.of("name", p.getName()));
    }

    @PostMapping("/{id}/test")
    @PreAuthorize("hasAuthority('PLT.EMAIL.EDIT')")
    public void test(@PathVariable long id, @Valid @RequestBody Test body) {
        requireOwner();
        EmailProvider p = providers.findById(id).orElseThrow(ApiException::notFound);
        mailer.send(p, null, null, body.to(), "Test email", "This email provider works.",
                PlatformMailer.html("It works", "<p>This email provider is set up correctly.</p>"));
    }

    @PutMapping("/options")
    @PreAuthorize("hasAuthority('PLT.EMAIL.EDIT')")
    public void options(@RequestBody Options body) {
        requireOwner();
        jdbc.sql("replace into platform_option (option_key, option_value) values ('signup.verifyEmail', ?)")
                .param(String.valueOf(body.verifyEmail())).update();
        logs.audit("SAVE", "PlatformOption", "signup.verifyEmail", null, body);
    }

    private void save(EmailProvider p, ProviderRequest r) {
        requireOwner();
        ProviderType type;
        try {
            type = ProviderType.valueOf(r.providerType());
        } catch (IllegalArgumentException e) {
            throw ApiException.bad("Unknown provider");
        }
        Map<String, String> plain = new LinkedHashMap<>();
        // A stored key is kept only while the provider stays the same.
        Map<String, String> secret = type.name().equals(p.getProviderType()) ? mailer.secrets(p) : new HashMap<>();
        for (ProviderType.Field f : type.fields) {
            String value = r.values().get(f.key());
            boolean given = value != null && !value.isBlank();
            if (f.secret()) {
                if (given) {
                    secret.put(f.key(), value.trim());
                }
                if (!secret.containsKey(f.key()) && !type.isSmtp()) {
                    throw ApiException.bad("Enter the " + f.label().toLowerCase(Locale.ROOT));
                }
            } else {
                if (!given) {
                    throw ApiException.bad("Enter the " + f.label().toLowerCase(Locale.ROOT));
                }
                plain.put(f.key(), value.trim());
            }
        }
        if (type == ProviderType.CUSTOM_API) {
            try {
                json.readTree(plain.get("body").replaceAll("\\{\\{\\w+}}", "x"));
            } catch (RuntimeException e) {
                throw ApiException.bad("The body is not valid JSON");
            }
        }
        p.setName(r.name());
        p.setProviderType(type.name());
        p.setFromAddress(r.fromAddress());
        p.setFromName(r.fromName());
        p.setSettings(json.writeValueAsString(plain));
        p.setSecretsCipher(secret.isEmpty() ? null : mailer.encrypt(secret));
        p.setActive(r.active());
        boolean makeDefault = r.active() && (r.defaultSender() || mailer.defaultProvider().isEmpty());
        if (makeDefault) {
            providers.findAll().forEach(other -> other.setDefaultSender(false));
        }
        p.setDefaultSender(makeDefault);
        providers.save(p);
        logs.audit("SAVE", "EmailProvider", p.getId(), null, Map.of("name", r.name(), "type", type.name()));
    }

    private static void requireOwner() {
        if (!RequestContext.get().owner()) {
            throw ApiException.forbidden("Only the system owner can do this");
        }
    }
}
