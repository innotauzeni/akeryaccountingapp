package com.telaccount.accounting.lending;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;
import java.util.*;

/**
 * Zimbabwe's public holidays for a year: the fixed dates, the ones that move with Easter, and Heroes' and Defence Forces days in August.
 * A holiday that falls on a Sunday is also kept on the Monday after (or the next free day), as is the custom. The government can
 * declare extra days in any year, so the list is a starting point to check, not the gazette.
 */
final class ZimbabweHolidays {
    record Day(LocalDate date, String name) {
    }

    static List<Day> forYear(int year) {
        LocalDate easter = easter(year);
        List<Day> base = new ArrayList<>(List.of(
                new Day(LocalDate.of(year, 1, 1), "New Year's Day"),
                new Day(LocalDate.of(year, 2, 21), "Robert Gabriel Mugabe National Youth Day"),
                new Day(easter.minusDays(2), "Good Friday"),
                new Day(easter.minusDays(1), "Easter Saturday"),
                new Day(easter, "Easter Sunday"),
                new Day(easter.plusDays(1), "Easter Monday"),
                new Day(LocalDate.of(year, 4, 18), "Independence Day"),
                new Day(LocalDate.of(year, 5, 1), "Workers' Day"),
                new Day(LocalDate.of(year, 5, 25), "Africa Day")));
        LocalDate heroes = LocalDate.of(year, 8, 1).with(TemporalAdjusters.dayOfWeekInMonth(2, DayOfWeek.MONDAY));
        base.add(new Day(heroes, "Heroes' Day"));
        base.add(new Day(heroes.plusDays(1), "Defence Forces Day"));
        base.add(new Day(LocalDate.of(year, 12, 22), "National Unity Day"));
        base.add(new Day(LocalDate.of(year, 12, 25), "Christmas Day"));
        base.add(new Day(LocalDate.of(year, 12, 26), "Boxing Day"));

        // On a Sunday, the next free weekday is a holiday too (Easter Sunday already has Easter Monday).
        Set<LocalDate> taken = new HashSet<>();
        base.forEach(d -> taken.add(d.date()));
        List<Day> all = new ArrayList<>(base);
        for (Day d : base) {
            if (d.date().getDayOfWeek() == DayOfWeek.SUNDAY && !d.date().equals(easter)) {
                LocalDate next = d.date().plusDays(1);
                while (taken.contains(next)) {
                    next = next.plusDays(1);
                }
                taken.add(next);
                all.add(new Day(next, d.name() + " (observed)"));
            }
        }
        all.sort(Comparator.comparing(Day::date));
        return all;
    }

    /** Western Easter Sunday, by the anonymous Gregorian algorithm. */
    static LocalDate easter(int year) {
        int a = year % 19, b = year / 100, c = year % 100, d = b / 4, e = b % 4, f = (b + 8) / 25, g = (b - f + 1) / 3;
        int h = (19 * a + b - d - g + 15) % 30, i = c / 4, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = (a + 11 * h + 22 * l) / 451;
        int month = (h + l - 7 * m + 114) / 31, day = (h + l - 7 * m + 114) % 31 + 1;
        return LocalDate.of(year, month, day);
    }

    private ZimbabweHolidays() {
    }
}
