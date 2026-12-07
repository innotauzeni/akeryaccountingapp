package com.telaccount.accounting.menu;

import com.telaccount.accounting.menu.domain.Permission;
import com.telaccount.accounting.menu.infrastructure.PermissionRepository;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Component;

import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

/** The menu tree is data: SectionModule > SystemModule > SubModule > Permission. */
@Component
public class MenuCatalogue {
    public record Item(String code, String name, String route, String group, List<String> actions,
                       Map<String, String> sentences) {
    }

    public record Module(Long id, String code, String name, String icon, boolean platformOnly, List<Item> items) {
    }

    public record Section(String code, String name, String color, List<Module> modules) {
    }

    private final PermissionRepository permissions;

    MenuCatalogue(PermissionRepository permissions) {
        this.permissions = permissions;
    }

    @Cacheable("menuCatalogue")
    public List<Section> sections() {
        List<Permission> all = permissions.catalogue();
        return group(all, p -> p.getSubModule().getModule().getSection().getId()).stream().map(sec -> {
            var section = sec.getFirst().getSubModule().getModule().getSection();
            return new Section(section.getCode(), section.getName(), section.getColor(),
                    group(sec, p -> p.getSubModule().getModule().getId()).stream().map(mod -> {
                        var m = mod.getFirst().getSubModule().getModule();
                        return new Module(m.getId(), m.getCode(), m.getName(), m.getIcon(), m.isPlatformOnly(),
                                group(mod, p -> p.getSubModule().getId()).stream().map(sub -> {
                                    var s = sub.getFirst().getSubModule();
                                    return new Item(s.getCode(), s.getName(), s.getRoute(), s.getGroupName(),
                                            sub.stream().map(p -> p.getSystemAction().getCode()).toList(),
                                            sub.stream().collect(Collectors.toMap(p -> p.getSystemAction().getCode(),
                                                    p -> sentence(p.getSystemAction().getSentence(), s.getName()))));
                                }).toList());
                    }).toList());
        }).toList();
    }

    /** What a subscriber's roles may hold: everything except platform owner screens. */
    public List<Section> forSubscribers(List<Section> all) {
        return filter(all, m -> !m.platformOnly(), i -> true);
    }

    /** Only what the permissions allow to be seen; empty modules and sections disappear. */
    public List<Section> visibleTo(List<Section> all, Set<String> granted) {
        return filter(all, m -> true, i -> granted.contains(i.code() + ".VIEW"));
    }

    public static Set<String> names(List<Section> tree) {
        return tree.stream().flatMap(s -> s.modules().stream()).flatMap(m -> m.items().stream())
                .flatMap(i -> i.actions().stream().map(a -> i.code() + "." + a)).collect(Collectors.toUnmodifiableSet());
    }

    private static List<Section> filter(List<Section> all, java.util.function.Predicate<Module> module,
                                        java.util.function.Predicate<Item> item) {
        return all.stream().map(s -> new Section(s.code(), s.name(), s.color(), s.modules().stream().filter(module)
                        .map(m -> new Module(m.id(), m.code(), m.name(), m.icon(), m.platformOnly(),
                                m.items().stream().filter(item).toList()))
                        .filter(m -> !m.items().isEmpty()).toList()))
                .filter(s -> !s.modules().isEmpty()).toList();
    }

    private static String sentence(String template, String screen) {
        return template == null ? screen : template.replace("{screen}", screen);
    }

    private static Collection<List<Permission>> group(List<Permission> rows, Function<Permission, Long> key) {
        return rows.stream().collect(Collectors.groupingBy(key, LinkedHashMap::new, Collectors.toList())).values();
    }
}
