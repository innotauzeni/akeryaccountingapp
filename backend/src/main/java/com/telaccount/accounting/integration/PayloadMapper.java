package com.telaccount.accounting.integration;

import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Turns one JSON document into another, driven by a template that a person writes, so two systems can be joined without code.
 * <pre>
 *   "name": "{{customer.fullName}}"              the value, with its type kept (a number stays a number)
 *   "note": "Order {{no}} from {{shop|upper}}"   text with values filled in
 *   "date": "{{ordered|date}}"                   filters after a bar: default:x upper lower trim number int round:2 abs neg date bool map:a=b;c=d replace:x:y urlencode
 *   "lines": {"$each": "items", "as": {...}}     one mapped object for each element of a list
 * </pre>
 * Inside a template, a path starts at the current item. <code>^.name</code> starts at the whole document, and <code>steps[0].id</code> reads the answer of an earlier call.
 * A property whose value comes out empty is left out, so optional fields are simply not sent.
 */
@Component
public class PayloadMapper {
    private static final Pattern WHOLE = Pattern.compile("^\\s*\\{\\{(.+?)\\}\\}\\s*$", Pattern.DOTALL);
    private static final Pattern PART = Pattern.compile("\\{\\{(.+?)\\}\\}", Pattern.DOTALL);
    private static final DateTimeFormatter[] DATES = {DateTimeFormatter.ofPattern("dd/MM/yyyy"), DateTimeFormatter.ofPattern("d/M/yyyy"), DateTimeFormatter.ofPattern("dd-MM-yyyy"),
            DateTimeFormatter.ofPattern("yyyy/MM/dd"), DateTimeFormatter.ofPattern("dd.MM.yyyy"), DateTimeFormatter.ofPattern("yyyyMMdd")};

    /** What a path can see: the item being worked on, the whole document, and the answers of earlier calls. */
    public record Scope(JsonNode item, JsonNode root, JsonNode steps, int index) {
        public Scope(JsonNode item, JsonNode root, JsonNode steps) {
            this(item, root, steps, 0);
        }
    }

    private final ObjectMapper json;

    PayloadMapper(ObjectMapper json) {
        this.json = json;
    }

    public JsonNode map(JsonNode template, Scope scope) {
        JsonNode out = walk(template, scope);
        return out == null ? json.valueToTree(null) : out;
    }

    private JsonNode walk(JsonNode t, Scope s) {
        if (t == null || t.isNull()) {
            return null;
        }
        if (t.isString()) {
            return text(t.asText(), s);
        }
        if (t.isObject()) {
            if (t.has("$each")) {
                return each(t, s);
            }
            ObjectNode out = json.createObjectNode();
            for (Map.Entry<String, JsonNode> e : t.properties()) {
                JsonNode v = walk(e.getValue(), s);
                if (v != null && !v.isNull() && !v.isMissingNode()) {
                    out.set(e.getKey(), v);
                }
            }
            return out;
        }
        if (t.isArray()) {
            ArrayNode out = json.createArrayNode();
            for (JsonNode n : t) {
                JsonNode v = walk(n, s);
                if (v != null && !v.isNull() && !v.isMissingNode()) {
                    out.add(v);
                }
            }
            return out;
        }
        return t;
    }

    private JsonNode each(JsonNode t, Scope s) {
        ArrayNode out = json.createArrayNode();
        JsonNode list = resolve(t.get("$each").asText().trim(), s);
        if (list == null || !list.isArray()) {
            return out;
        }
        JsonNode as = t.get("as");
        int i = 0;
        for (JsonNode element : list) {
            if (++i > 1000) {
                throw ApiException.bad("A list can have up to 1000 lines");
            }
            JsonNode v = walk(as, new Scope(element, s.root(), s.steps(), i));
            if (v != null && !v.isNull() && !v.isMissingNode()) {
                out.add(v);
            }
        }
        return out;
    }

    private JsonNode text(String template, Scope s) {
        Matcher whole = WHOLE.matcher(template);
        if (whole.matches() && template.indexOf("{{", template.indexOf("{{") + 2) < 0) {
            return evaluate(whole.group(1), s);
        }
        Matcher m = PART.matcher(template);
        if (!m.find()) {
            return json.valueToTree(template);
        }
        StringBuilder sb = new StringBuilder();
        m.reset();
        int last = 0;
        while (m.find()) {
            sb.append(template, last, m.start());
            sb.append(render(evaluate(m.group(1), s)));
            last = m.end();
        }
        sb.append(template.substring(last));
        return json.valueToTree(sb.toString());
    }

    /** Text for a value placed inside a sentence. */
    public static String render(JsonNode v) {
        if (v == null || v.isNull() || v.isMissingNode()) {
            return "";
        }
        if (v.isString()) {
            return v.asText();
        }
        if (v.isNumber()) {
            return v.decimalValue().stripTrailingZeros().toPlainString();
        }
        return v.toString();
    }

    // ---- paths and filters

    private JsonNode evaluate(String expression, Scope s) {
        List<String> parts = splitBars(expression);
        JsonNode v = resolve(parts.get(0).trim(), s);
        for (int i = 1; i < parts.size(); i++) {
            v = filter(v, parts.get(i).trim());
        }
        return v;
    }

    private static List<String> splitBars(String x) {
        List<String> out = new ArrayList<>();
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < x.length(); i++) {
            char ch = x.charAt(i);
            if (ch == '|' && (i + 1 >= x.length() || x.charAt(i + 1) != '|')) {
                out.add(b.toString());
                b.setLength(0);
            } else {
                b.append(ch);
            }
        }
        out.add(b.toString());
        return out;
    }

    /** a.b[0].c, a.0.b, $ for the item, ^.a for the whole document, steps[1].id for an earlier answer. Anything that is not there is null. */
    public JsonNode resolve(String path, Scope s) {
        String p = path.trim();
        JsonNode node;
        if (p.equals("$") || p.equals(".")) {
            return s.item();
        }
        if (p.equals("$index")) {
            return s.index() > 0 ? json.valueToTree(s.index()) : null;
        }
        if (p.startsWith("^.") || p.equals("^")) {
            node = s.root();
            p = p.length() > 2 ? p.substring(2) : "";
        } else if (p.startsWith("$.")) {
            node = s.item();
            p = p.substring(2);
        } else if (p.startsWith("steps[") || p.startsWith("steps.")) {
            node = s.steps();
            p = p.substring(5);
            if (p.startsWith(".")) {
                p = p.substring(1);
            }
        } else {
            node = s.item();
        }
        for (String segment : p.replace("[", ".").replace("]", "").split("\\.")) {
            if (segment.isEmpty()) {
                continue;
            }
            if (node == null || node.isNull() || node.isMissingNode()) {
                return null;
            }
            if (node.isArray()) {
                try {
                    node = node.get(Integer.parseInt(segment));
                } catch (NumberFormatException e) {
                    return null;
                }
            } else if (node.isObject()) {
                node = node.get(segment);
            } else {
                return null;
            }
        }
        return node == null || node.isMissingNode() ? null : node;
    }

    private JsonNode filter(JsonNode v, String spec) {
        String[] a = spec.split(":", -1);
        String name = a[0].trim();
        boolean empty = v == null || v.isNull() || v.isMissingNode() || v.isString() && v.asText().isBlank();
        String s = v == null || v.isNull() ? "" : render(v);
        try {
            switch (name) {
                case "default":
                    return empty ? literal(spec.substring(spec.indexOf(':') + 1)) : v;
                case "upper":
                    return empty ? v : json.valueToTree(s.toUpperCase(Locale.ROOT));
                case "lower":
                    return empty ? v : json.valueToTree(s.toLowerCase(Locale.ROOT));
                case "trim":
                    return empty ? v : json.valueToTree(s.trim());
                case "number":
                    return empty ? null : json.valueToTree(toNumber(v));
                case "int":
                    return empty ? null : json.valueToTree(toNumber(v).setScale(0, RoundingMode.HALF_UP).longValueExact());
                case "round":
                    return empty ? null : json.valueToTree(toNumber(v).setScale(a.length > 1 ? Integer.parseInt(a[1].trim()) : 2, RoundingMode.HALF_UP));
                case "abs":
                    return empty ? null : json.valueToTree(toNumber(v).abs());
                case "neg":
                    return empty ? null : json.valueToTree(toNumber(v).negate());
                case "bool":
                    return empty ? null : json.valueToTree(v.isBoolean() ? v.asBoolean() : Set.of("true", "yes", "y", "1", "on").contains(s.trim().toLowerCase(Locale.ROOT)));
                case "date":
                    return empty ? null : json.valueToTree(toDate(v, a.length > 1 ? spec.substring(spec.indexOf(':') + 1) : null).toString());
                case "replace":
                    return empty || a.length < 3 ? v : json.valueToTree(s.replace(a[1], a[2]));
                case "urlencode":
                    return json.valueToTree(URLEncoder.encode(s, StandardCharsets.UTF_8));
                case "map": {
                    for (String pair : spec.substring(spec.indexOf(':') + 1).split(";")) {
                        int eq = pair.indexOf('=');
                        if (eq > 0 && pair.substring(0, eq).trim().equalsIgnoreCase(s.trim())) {
                            return literal(pair.substring(eq + 1).trim());
                        }
                    }
                    return v;
                }
                default:
                    throw ApiException.bad("Unknown filter \"" + name + "\" in {{ ... | " + spec + " }}");
            }
        } catch (ArithmeticException | NumberFormatException e) {
            throw ApiException.bad("\"" + s + "\" cannot be used with the filter \"" + name + "\"");
        }
    }

    private JsonNode literal(String x) {
        String t = x.trim();
        if (t.matches("-?\\d+(\\.\\d+)?")) {
            return json.valueToTree(new BigDecimal(t));
        }
        if (t.equals("true") || t.equals("false")) {
            return json.valueToTree(Boolean.parseBoolean(t));
        }
        return json.valueToTree(t);
    }

    private static BigDecimal toNumber(JsonNode v) {
        if (v.isNumber()) {
            return v.decimalValue();
        }
        String t = v.asText().replaceAll("[\\s,$]|USD|ZWG|ZiG", "");
        return new BigDecimal(t);
    }

    private static LocalDate toDate(JsonNode v, String pattern) {
        if (v.isNumber()) {
            long n = v.asLong();
            return Instant.ofEpochMilli(n > 100_000_000_000L ? n : n * 1000).atZone(ZoneOffset.UTC).toLocalDate();
        }
        String t = v.asText().trim();
        if (pattern != null && !pattern.isBlank()) {
            try {
                return LocalDate.parse(t, DateTimeFormatter.ofPattern(pattern.trim()));
            } catch (RuntimeException e) {
                throw ApiException.bad("\"" + t + "\" is not a date written as " + pattern);
            }
        }
        if (t.matches("\\d{9,13}")) {
            long n = Long.parseLong(t);
            return Instant.ofEpochMilli(t.length() > 10 ? n : n * 1000).atZone(ZoneOffset.UTC).toLocalDate();
        }
        try {
            return LocalDate.parse(t);
        } catch (RuntimeException ignored) {
            // try the other forms
        }
        try {
            return OffsetDateTime.parse(t).toLocalDate();
        } catch (RuntimeException ignored) {
            // try the other forms
        }
        try {
            return LocalDateTime.parse(t.replace(' ', 'T')).toLocalDate();
        } catch (RuntimeException ignored) {
            // try the other forms
        }
        for (DateTimeFormatter f : DATES) {
            try {
                return LocalDate.parse(t, f);
            } catch (RuntimeException ignored) {
                // try the next
            }
        }
        throw ApiException.bad("\"" + t + "\" is not a date. Write it as 2026-12-31, 31/12/2026 or give the pattern: {{ x | date:dd MMM yyyy }}");
    }
}
