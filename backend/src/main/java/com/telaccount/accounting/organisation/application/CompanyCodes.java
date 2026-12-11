package com.telaccount.accounting.organisation.application;

import java.util.Locale;

/** A company's short code, made from its name and its number so no two companies share one: "Yambukai Microfinance" becomes YAM-2371. */
public final class CompanyCodes {
    public static String of(String name, long id) {
        String letters = (name == null ? "" : name).replaceAll("[^A-Za-z]", "").toUpperCase(Locale.ROOT);
        String prefix = letters.length() >= 3 ? letters.substring(0, 3) : (letters + "XXX").substring(0, 3);
        return prefix + "-" + String.format("%04d", id);
    }

    /** Used while a company is first saved, before it has a number to build its real code from. */
    public static String placeholder() {
        return "NEW-" + java.util.UUID.randomUUID().toString().substring(0, 8).toUpperCase(Locale.ROOT);
    }

    private CompanyCodes() {
    }
}
