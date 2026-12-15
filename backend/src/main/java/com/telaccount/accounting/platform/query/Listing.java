package com.telaccount.accounting.platform.query;

import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.persistence.criteria.Path;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.*;

/**
 * Generic list queries from request parameters: q, page, size, sort=field,asc|desc, f_field=value, from, to.
 * Each list names the fields that may be searched, filtered and sorted; nothing else is reachable.
 */
public record Listing(List<String> search, Set<String> filters, Set<String> sortable) {

    public static Listing of(String search, String filters, String sortable) {
        return new Listing(split(search), Set.copyOf(split(filters)), Set.copyOf(split(sortable)));
    }

    public PageRequest page(Map<String, String> params) {
        int page = Math.max(number(params.get("page"), 0), 0);
        int size = Math.clamp(number(params.get("size"), 20), 1, 200);
        Sort order = Sort.by(Sort.Direction.DESC, "id");
        String[] sort = params.getOrDefault("sort", "").split(",");
        if (sortable.contains(sort[0])) {
            order = Sort.by(sort.length > 1 && sort[1].equals("desc") ? Sort.Direction.DESC : Sort.Direction.ASC, sort[0]);
        }
        return PageRequest.of(page, size, order);
    }

    public <T> Specification<T> where(Map<String, String> params) {
        return (root, query, cb) -> {
            List<Predicate> all = new ArrayList<>();
            String q = params.getOrDefault("q", "").trim();
            if (!q.isEmpty() && !search.isEmpty()) {
                all.add(cb.or(search.stream()
                        .map(f -> cb.like(cb.lower(root.get(f)), "%" + q.toLowerCase(Locale.ROOT) + "%"))
                        .toArray(Predicate[]::new)));
            }
            for (String field : filters) {
                String value = params.get("f_" + field);
                if (value == null || value.isBlank()) {
                    continue;
                }
                Path<Object> path = root.get(field);
                Class<?> type = path.getJavaType();
                Object typed = type == boolean.class || type == Boolean.class ? Boolean.valueOf(value)
                        : type == Long.class || type == long.class ? Long.valueOf(number(value, -1))
                        : value;
                all.add(cb.equal(path, typed));
            }
            LocalDate from = date(params.get("from")), to = date(params.get("to"));
            ZoneId zone = ZoneId.systemDefault();
            if (from != null) {
                all.add(cb.greaterThanOrEqualTo(root.get("createdAt"), from.atStartOfDay(zone).toInstant()));
            }
            if (to != null) {
                all.add(cb.lessThan(root.get("createdAt"), to.plusDays(1).atStartOfDay(zone).toInstant()));
            }
            return cb.and(all.toArray(Predicate[]::new));
        };
    }

    /** For short lists assembled in memory from several tables. */
    public static <T> PageResult<T> inMemory(List<T> rows, Map<String, String> params,
                                             java.util.function.Function<T, String> text) {
        String q = params.getOrDefault("q", "").trim().toLowerCase(Locale.ROOT);
        List<T> found = rows.stream().filter(r -> text.apply(r).toLowerCase(Locale.ROOT).contains(q)).filter(r -> matchesFilters(r, params)).toList();
        int size = Math.clamp(number(params.get("size"), 20), 1, 200);
        int start = (int) Math.min((long) Math.max(number(params.get("page"), 0), 0) * size, found.size());
        return new PageResult<>(found.subList(start, Math.min(start + size, found.size())), found.size());
    }

    /** The filter boxes of a screen arrive as f_<field>=<value>: a row passes if each named field reads that value (a field the row does not have is not a filter on it). */
    private static boolean matchesFilters(Object row, Map<String, String> params) {
        for (Map.Entry<String, String> e : params.entrySet()) {
            if (!e.getKey().startsWith("f_") || e.getValue() == null || e.getValue().isBlank()) {
                continue;
            }
            String field = e.getKey().substring(2);
            Object value;
            if (row instanceof Map<?, ?> m) {
                if (!m.containsKey(field)) {
                    continue;
                }
                value = m.get(field);
            } else if (row.getClass().isRecord()) {
                java.lang.reflect.RecordComponent found = null;
                for (java.lang.reflect.RecordComponent c : row.getClass().getRecordComponents()) {
                    if (c.getName().equals(field)) {
                        found = c;
                    }
                }
                if (found == null) {
                    continue;
                }
                try {
                    java.lang.reflect.Method accessor = found.getAccessor();
                    accessor.setAccessible(true);
                    value = accessor.invoke(row);
                } catch (ReflectiveOperationException ex) {
                    continue;
                }
            } else {
                continue;
            }
            if (!String.valueOf(value).equals(e.getValue())) {
                return false;
            }
        }
        return true;
    }

    private static List<String> split(String s) {
        return s.isBlank() ? List.of() : List.of(s.split(","));
    }

    private static int number(String value, int otherwise) {
        try {
            return value == null ? otherwise : Integer.parseInt(value);
        } catch (NumberFormatException e) {
            throw ApiException.bad("Invalid number: " + value);
        }
    }

    private static LocalDate date(String value) {
        try {
            return value == null || value.isBlank() ? null : LocalDate.parse(value);
        } catch (DateTimeParseException e) {
            throw ApiException.bad("Invalid date: " + value);
        }
    }
}
