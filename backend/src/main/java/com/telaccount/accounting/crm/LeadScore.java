package com.telaccount.accounting.crm;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * How promising a lead looks, from 0 to 100, by plain rules a salesperson can read: how well it is known, where it came from, how far
 * it has got, how recently someone spoke to it, and whether money is on the table. The reasons are returned with the score so nobody
 * has to trust a number they cannot explain. Change the weights here and nowhere else.
 */
final class LeadScore {
    record Input(String status, boolean email, boolean phone, boolean contact, String source, int openDeals, BigDecimal openDealValue,
                 Integer daysSinceTalked, int overdue, long ageDays) {
    }

    /** grade is HOT, WARM or COLD for live leads, and CUSTOMER or LOST once the lead is closed. */
    record Result(Integer score, String grade, List<String> reasons) {
    }

    private LeadScore() {
    }

    static Result of(Input in) {
        if ("CONVERTED".equals(in.status())) {
            return new Result(null, "CUSTOMER", List.of("Already a customer"));
        }
        if ("LOST".equals(in.status())) {
            return new Result(null, "LOST", List.of("Marked lost"));
        }
        int score = 20;
        List<String> why = new ArrayList<>();
        if (in.email()) {
            score += 10;
            why.add("+10 has an email address");
        }
        if (in.phone()) {
            score += 10;
            why.add("+10 has a phone number");
        }
        if (in.contact()) {
            score += 5;
            why.add("+5 a contact person is known");
        }
        int source = sourceWeight(in.source());
        if (source != 0) {
            score += source;
            why.add("+" + source + " came from " + in.source().trim());
        }
        if ("CONTACTED".equals(in.status())) {
            score += 10;
            why.add("+10 already contacted");
        } else if ("QUALIFIED".equals(in.status())) {
            score += 25;
            why.add("+25 qualified");
        }
        Integer talked = in.daysSinceTalked();
        if (talked != null && talked <= 7) {
            score += 15;
            why.add("+15 spoken to in the last 7 days");
        } else if (talked != null && talked <= 30) {
            score += 8;
            why.add("+8 spoken to in the last 30 days");
        } else if (talked == null && in.ageDays() > 7) {
            score -= 10;
            why.add("-10 nobody has followed it up yet");
        } else if (talked != null && talked > 30 && in.ageDays() > 60) {
            score -= 15;
            why.add("-15 gone quiet for over 30 days");
        }
        if (in.openDeals() > 0) {
            score += 15;
            why.add("+15 has an open deal");
            if (in.openDealValue() != null && in.openDealValue().compareTo(new BigDecimal("1000")) >= 0) {
                score += 5;
                why.add("+5 the deal is worth 1,000 or more");
            }
        }
        if (in.overdue() > 0) {
            score -= 10;
            why.add("-10 a follow-up is overdue");
        }
        score = Math.max(0, Math.min(100, score));
        return new Result(score, score >= 70 ? "HOT" : score >= 40 ? "WARM" : "COLD", why);
    }

    private static int sourceWeight(String source) {
        if (source == null) {
            return 0;
        }
        String s = source.toLowerCase(Locale.ROOT);
        if (s.contains("referr") || s.contains("existing") || s.contains("repeat")) {
            return 15;
        }
        if (s.contains("web") || s.contains("walk")) {
            return 8;
        }
        if (s.contains("event") || s.contains("exhib") || s.contains("trade show")) {
            return 5;
        }
        if (s.contains("facebook") || s.contains("whatsapp") || s.contains("social") || s.contains("instagram")) {
            return 3;
        }
        return 0;
    }
}
