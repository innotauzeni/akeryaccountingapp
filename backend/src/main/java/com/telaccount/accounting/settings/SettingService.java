package com.telaccount.accounting.settings;

import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

/** Value resolution: default, then organisation, then company, then branch. */
@Service
public class SettingService {
    public record Definition(String settingKey, String groupName, String label, String valueType, String defaultValue,
                             String options, String help) {
    }

    private final JdbcClient jdbc;
    private final SettingValueRepository values;
    private final LogService logs;

    SettingService(JdbcClient jdbc, SettingValueRepository values, LogService logs) {
        this.jdbc = jdbc;
        this.values = values;
        this.logs = logs;
    }

    public List<Definition> definitions() {
        return jdbc.sql("select setting_key, group_name, label, value_type, default_value, options, help from setting_definition order by sort_order")
                .query(Definition.class).list();
    }

    public Map<String, String> effective(Long companyId, Long branchId) {
        long company = companyId == null ? 0 : companyId, branch = branchId == null ? 0 : branchId;
        Map<String, String> result = new LinkedHashMap<>();
        definitions().forEach(d -> result.put(d.settingKey(), d.defaultValue()));
        values.findByCompanyIdIn(List.of(0L, company)).stream()
                .filter(v -> v.getBranchId() == 0 || v.getBranchId() == branch)
                .sorted(Comparator.comparing((SettingValue v) -> v.getCompanyId()).thenComparing(SettingValue::getBranchId))
                .forEach(v -> result.put(v.getSettingKey(), v.getSettingValue()));
        return result;
    }

    /** Only what is stored at one level, so the screen can show what is overridden there. */
    public Map<String, String> storedAt(long companyId, long branchId) {
        Map<String, String> result = new LinkedHashMap<>();
        values.findByCompanyIdIn(List.of(companyId)).stream().filter(v -> v.getBranchId() == branchId)
                .forEach(v -> result.put(v.getSettingKey(), v.getSettingValue()));
        return result;
    }

    /** A blank value removes the override at this level. */
    @Transactional
    public void save(long companyId, long branchId, Map<String, String> changes) {
        Map<String, Definition> known = new HashMap<>();
        definitions().forEach(d -> known.put(d.settingKey(), d));
        changes.forEach((key, value) -> {
            Definition d = known.get(key);
            if (d == null) {
                throw ApiException.bad("Unknown setting " + key);
            }
            var existing = values.findByCompanyIdAndBranchIdAndSettingKey(companyId, branchId, key);
            if (value == null || value.isBlank()) {
                existing.ifPresent(values::delete);
                return;
            }
            validate(d, value);
            SettingValue row = existing.orElseGet(SettingValue::new);
            String old = row.getSettingValue();
            row.setCompanyId(companyId);
            row.setBranchId(branchId);
            row.setSettingKey(key);
            row.setSettingValue(value);
            values.save(row);
            boolean image = d.valueType().equals("IMAGE");
            logs.audit("UPDATE", "Setting", key, image || old == null ? null : Map.of("value", old),
                    Map.of("value", image ? "(image)" : value));
        });
    }

    private static boolean within(String range, int value) {
        if (range == null) {
            return true;
        }
        String[] limits = range.split(",");
        return value >= Integer.parseInt(limits[0]) && value <= Integer.parseInt(limits[1]);
    }

    private static void validate(Definition d, String value) {
        boolean ok = switch (d.valueType()) {
            case "COLOR" -> value.matches("#[0-9a-fA-F]{6}");
            case "NUMBER" -> value.matches("\\d{1,3}") && within(d.options(), Integer.parseInt(value));
            case "SELECT" -> Arrays.stream(d.options().split("\\|")).anyMatch(o -> o.split(":", 2)[0].equals(value));
            case "BOOLEAN" -> value.equals("true") || value.equals("false");
            case "ROUTE" -> value.matches("(/[a-z0-9-]+){1,4}");
            case "TEXTAREA" -> value.length() <= 1000;
            case "IMAGE" -> value.length() <= 700_000 && value.matches("data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+");
            default -> value.length() <= 200;
        };
        if (!ok) {
            throw ApiException.bad("Invalid value for " + d.label());
        }
    }
}
