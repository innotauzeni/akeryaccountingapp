package com.telaccount.accounting.platform.tracking;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Reads the browser's user agent, improved by the hints the browser volunteers. */
public final class DeviceParser {
    public record Device(String type, String model, String browser, String os) {
    }

    private static final Map<Pattern, String> BROWSERS = new LinkedHashMap<>();

    static {
        String[][] known = {{"Edg(?:e|A|iOS)?", "Edge"}, {"OPR|Opera", "Opera"}, {"SamsungBrowser", "Samsung Internet"},
                {"Firefox|FxiOS", "Firefox"}, {"CriOS|Chrome", "Chrome"}, {"Version", "Safari"}, {"curl", "curl"}, {"node", "Node"}};
        for (String[] k : known) {
            BROWSERS.put(Pattern.compile("(?:" + k[0] + ")[/ ](\\d+)?", Pattern.CASE_INSENSITIVE), k[1]);
        }
    }

    private DeviceParser() {
    }

    public static Device parse(String agent, String model, String platform, String platformVersion) {
        String ua = agent == null ? "" : agent;
        String browser = "Unknown browser";
        for (var entry : BROWSERS.entrySet()) {
            Matcher m = entry.getKey().matcher(ua);
            if (m.find()) {
                browser = (entry.getValue() + " " + (m.group(1) == null ? "" : m.group(1))).trim();
                break;
            }
        }
        String os = ua.contains("Windows NT 10") ? "Windows 10/11" : ua.contains("Windows") ? "Windows"
                : ua.contains("iPhone") || ua.contains("iPad") ? "iOS" : ua.contains("Mac OS X") ? "macOS"
                : ua.contains("CrOS") ? "ChromeOS" : ua.contains("Linux") ? "Linux" : "Unknown system";
        String foundModel = null;
        Matcher android = Pattern.compile("Android ([\\d.]+)(?:;\\s*([^;)]+))?").matcher(ua);
        if (android.find()) {
            os = "Android " + android.group(1);
            String name = android.group(2);
            // Modern Chrome hides the model behind the letter K.
            foundModel = name == null || name.trim().equals("K") ? null : name.replaceAll(" Build.*$", "").trim();
        }
        if (model != null && !model.isBlank()) {
            foundModel = model;
        }
        if ("Windows".equals(platform) && platformVersion != null && platformVersion.matches("\\d+.*")) {
            os = Integer.parseInt(platformVersion.split("\\.")[0]) >= 13 ? "Windows 11" : "Windows 10";
        } else if ("Android".equals(platform) && platformVersion != null && !platformVersion.isBlank()) {
            os = "Android " + platformVersion;
        }
        String type = ua.contains("iPad") || ua.contains("Tablet") || ua.contains("Android") && !ua.contains("Mobile") ? "Tablet"
                : ua.contains("Mobi") || ua.contains("iPhone") ? "Phone" : ua.isBlank() ? "Unknown" : "Computer";
        return new Device(type, cut(foundModel, 120), cut(browser, 60), cut(os, 60));
    }

    private static String cut(String s, int max) {
        return s == null || s.length() <= max ? s : s.substring(0, max);
    }
}
