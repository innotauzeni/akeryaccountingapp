package com.telaccount.accounting.template;

import java.util.*;
import java.util.regex.Pattern;

/**
 * What a print design may contain. Whatever arrives — from the designer, an imported file or the AI — is rebuilt from
 * these allowed values, so a design can only ever describe a layout.
 */
final class TemplateSpec {
    static final List<String> BLOCKS = List.of("logo", "company", "title", "party", "facts", "items", "totals", "notes",
            "extras", "text", "image", "signature", "line", "spacer", "footer");
    static final List<String> WIDTHS = List.of("full", "half", "third", "two-thirds");
    static final List<String> ALIGNS = List.of("left", "center", "right");
    static final List<String> BORDERS = List.of("none", "top", "bottom", "box", "left");
    static final List<String> TABLES = List.of("lines", "striped", "grid", "plain");
    static final List<String> SIZES = List.of("A4", "letter", "receipt");
    static final List<String> FONTS = List.of("sans", "serif", "mono");
    private static final Pattern COLOUR = Pattern.compile("#[0-9a-fA-F]{6}");
    private static final Pattern IMAGE = Pattern.compile("data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+");

    private TemplateSpec() {
    }

    static Map<String, Object> clean(Object raw) {
        Map<?, ?> in = raw instanceof Map<?, ?> m ? m : Map.of();
        Map<?, ?> page = in.get("page") instanceof Map<?, ?> m ? m : Map.of();
        Map<String, Object> cleanPage = new LinkedHashMap<>();
        cleanPage.put("size", choice(page.get("size"), SIZES));
        cleanPage.put("font", choice(page.get("font"), FONTS));
        cleanPage.put("fontSize", number(page.get("fontSize"), 8, 18, 12));
        cleanPage.put("margin", number(page.get("margin"), 0, 25, 12));
        cleanPage.put("color", colour(page.get("color"), "#0b2a66"));
        List<Map<String, Object>> blocks = new ArrayList<>();
        if (in.get("blocks") instanceof List<?> list) {
            for (Object item : list) {
                if (blocks.size() == 60 || !(item instanceof Map<?, ?> b) || !BLOCKS.contains(String.valueOf(b.get("type")))) {
                    continue;
                }
                blocks.add(block(b));
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("page", cleanPage);
        out.put("blocks", blocks);
        return out;
    }

    private static Map<String, Object> block(Map<?, ?> in) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("type", String.valueOf(in.get("type")));
        out.put("width", choice(in.get("width"), WIDTHS));
        out.put("align", choice(in.get("align"), ALIGNS));
        out.put("fontSize", number(in.get("fontSize"), 0, 48, 0));
        out.put("bold", Boolean.TRUE.equals(in.get("bold")));
        out.put("color", colour(in.get("color"), ""));
        out.put("background", colour(in.get("background"), ""));
        out.put("border", choice(in.get("border"), BORDERS));
        String text = in.get("text") instanceof String s ? s : "";
        out.put("text", text.length() > 2000 ? text.substring(0, 2000) : text);
        out.put("height", number(in.get("height"), 0, 400, 0));
        out.put("tableStyle", choice(in.get("tableStyle"), TABLES));
        if (in.get("src") instanceof String src && src.length() <= 700_000 && IMAGE.matcher(src).matches()) {
            out.put("src", src);
        }
        return out;
    }

    private static String choice(Object value, List<String> allowed) {
        return value instanceof String s && allowed.contains(s) ? s : allowed.getFirst();
    }

    private static int number(Object value, int min, int max, int fallback) {
        return value instanceof Number n ? Math.clamp(n.intValue(), min, max) : fallback;
    }

    private static String colour(Object value, String fallback) {
        return value instanceof String s && COLOUR.matcher(s).matches() ? s : fallback;
    }
}
