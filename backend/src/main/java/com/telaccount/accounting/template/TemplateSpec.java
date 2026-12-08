package com.telaccount.accounting.template;

import java.util.*;
import java.util.regex.Pattern;

/**
 * What a print design may contain. Whatever arrives — from the designer, an imported file or the AI — is rebuilt from
 * these allowed values, so a design can only ever describe a layout.
 */
final class TemplateSpec {
    static final List<String> ELEMENTS = List.of("text", "value", "logo", "picture", "box", "line", "company", "party", "details",
            "items", "totals", "notes", "extras", "signature", "qr", "fiscal", "footer");
    static final List<String> FONTS = List.of("sans", "arial", "verdana", "trebuchet", "georgia", "times", "mono");
    static final List<String> ALIGNS = List.of("left", "center", "right");
    static final List<String> VALIGNS = List.of("top", "middle", "bottom");
    static final List<String> GRADIENTS = List.of("right", "down", "diagonal");
    static final List<String> SHAPES = List.of("box", "ellipse");
    static final List<String> TABLES = List.of("lines", "striped", "grid", "plain");
    static final List<String> SIZES = List.of("A4", "letter", "receipt");
    static final List<String> VALUES = List.of("title", "number", "date", "due", "currency", "reference", "party", "partyDetails",
            "total", "company", "address", "phone", "email", "website", "tin", "vat", "bp", "branch");
    static final List<String> FITS = List.of("contain", "cover", "stretch");
    private static final Pattern COLOUR = Pattern.compile("#[0-9a-fA-F]{6}");
    private static final Pattern IMAGE = Pattern.compile("data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+");

    private TemplateSpec() {
    }

    static Map<String, Object> clean(Object raw) {
        Map<?, ?> in = raw instanceof Map<?, ?> m ? m : Map.of();
        Map<?, ?> page = in.get("page") instanceof Map<?, ?> m ? m : Map.of();
        Map<String, Object> cleanPage = new LinkedHashMap<>();
        cleanPage.put("size", choice(page.get("size"), SIZES));
        cleanPage.put("color", colour(page.get("color"), "#ffffff"));
        cleanPage.put("accent", colour(page.get("accent"), "#0b2a66"));
        List<Map<String, Object>> elements = new ArrayList<>();
        if (in.get("elements") instanceof List<?> list) {
            for (Object item : list) {
                if (elements.size() < 120 && item instanceof Map<?, ?> e && ELEMENTS.contains(String.valueOf(e.get("type")))) {
                    elements.add(element(e));
                }
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("page", cleanPage);
        out.put("elements", elements);
        return out;
    }

    private static Map<String, Object> element(Map<?, ?> in) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("type", String.valueOf(in.get("type")));
        out.put("x", number(in.get("x"), -50, 250, 10));
        out.put("y", number(in.get("y"), -50, 600, 10));
        out.put("w", number(in.get("w"), 1, 300, 60));
        out.put("h", number(in.get("h"), 0.2, 400, 10));
        out.put("locked", Boolean.TRUE.equals(in.get("locked")));
        out.put("font", choice(in.get("font"), FONTS));
        out.put("size", number(in.get("size"), 5, 72, 10));
        out.put("color", colour(in.get("color"), "#0f172a"));
        for (String flag : List.of("bold", "italic", "underline", "upper", "numbers")) {
            out.put(flag, Boolean.TRUE.equals(in.get(flag)));
        }
        out.put("align", choice(in.get("align"), ALIGNS));
        out.put("valign", choice(in.get("valign"), VALIGNS));
        out.put("spacing", number(in.get("spacing"), 0, 1, 0));
        out.put("lineHeight", number(in.get("lineHeight"), 0.8, 3, 1.35));
        out.put("fill", colour(in.get("fill"), ""));
        out.put("fill2", colour(in.get("fill2"), ""));
        out.put("gradient", choice(in.get("gradient"), GRADIENTS));
        out.put("borderColor", colour(in.get("borderColor"), ""));
        out.put("borderWidth", number(in.get("borderWidth"), 0, 5, 0));
        out.put("radius", number(in.get("radius"), 0, 40, 0));
        out.put("padding", number(in.get("padding"), 0, 20, 0));
        out.put("opacity", number(in.get("opacity"), 0.05, 1, 1));
        String text = in.get("text") instanceof String s ? s : "";
        out.put("text", text.length() > 2000 ? text.substring(0, 2000) : text);
        out.put("field", in.get("field") instanceof String f && VALUES.contains(f) ? f : "");
        out.put("shape", choice(in.get("shape"), SHAPES));
        out.put("tableStyle", choice(in.get("tableStyle"), TABLES));
        out.put("headFill", colour(in.get("headFill"), ""));
        out.put("headColor", colour(in.get("headColor"), "#ffffff"));
        out.put("fit", choice(in.get("fit"), FITS));
        if (in.get("src") instanceof String src && src.length() <= 700_000 && IMAGE.matcher(src).matches()) {
            out.put("src", src);
        }
        return out;
    }

    private static String choice(Object value, List<String> allowed) {
        return value instanceof String s && allowed.contains(s) ? s : allowed.getFirst();
    }

    private static double number(Object value, double min, double max, double fallback) {
        double n = value instanceof Number x && Double.isFinite(x.doubleValue()) ? x.doubleValue() : fallback;
        return Math.round(Math.clamp(n, min, max) * 100) / 100.0;
    }

    private static String colour(Object value, String fallback) {
        return value instanceof String s && COLOUR.matcher(s).matches() ? s : fallback;
    }
}
