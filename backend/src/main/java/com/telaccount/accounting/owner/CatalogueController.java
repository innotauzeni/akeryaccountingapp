package com.telaccount.accounting.owner;

import com.telaccount.accounting.lookup.*;
import com.telaccount.accounting.lookup.Currency;
import com.telaccount.accounting.menu.domain.*;
import com.telaccount.accounting.menu.infrastructure.*;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.*;
import java.util.function.Function;

/** Master data only the system owner maintains: currencies, business categories and the menu. */
@RestController
@RequestMapping("/api/platform")
class CatalogueController {
    record CurrencyRequest(@NotBlank @Pattern(regexp = "[A-Z]{3}") String code, @NotBlank @Size(max = 60) String name,
                           @Size(max = 8) String symbol, @Min(0) @Max(4) int decimalPlaces, boolean active) {
    }

    record CategoryRequest(@NotBlank @Size(max = 80) String name, boolean active) {
    }

    record MenuView(String id, String level, String code, String name, String parent, String parentKey, String groupName,
                    String route, String icon, int sortOrder, boolean active) {
    }

    record MenuRequest(@NotBlank @Size(max = 80) String name, int sortOrder, boolean active, String level, String parentKey,
                       @Size(max = 60) String groupName, @Size(max = 120) String route, String icon, Set<String> actions) {
    }

    private static final Listing CURRENCIES = Listing.of("code,name", "active", "code,name");
    private static final Listing CATEGORIES = Listing.of("name", "active", "name");

    private final CurrencyRepository currencies;
    private final BusinessCategoryRepository categories;
    private final SectionModuleRepository sections;
    private final SystemModuleRepository modules;
    private final SubModuleRepository subModules;
    private final LogService logs;
    private final SystemActionRepository actions;
    private final PermissionRepository permissions;

    CatalogueController(CurrencyRepository currencies, BusinessCategoryRepository categories,
                        SectionModuleRepository sections, SystemModuleRepository modules,
                        SubModuleRepository subModules, LogService logs,
                        SystemActionRepository actions, PermissionRepository permissions) {
        this.currencies = currencies;
        this.categories = categories;
        this.sections = sections;
        this.modules = modules;
        this.subModules = subModules;
        this.logs = logs;
        this.actions = actions;
        this.permissions = permissions;
    }

    @GetMapping("/currencies")
    @PreAuthorize("hasAuthority('PLT.CURRENCY.VIEW')")
    PageResult<Currency> currencies(@RequestParam Map<String, String> params) {
        return PageResult.of(currencies.findAll(CURRENCIES.<Currency>where(params), CURRENCIES.page(params)), Function.identity());
    }

    @PostMapping("/currencies")
    @PreAuthorize("hasAuthority('PLT.CURRENCY.CREATE')")
    void createCurrency(@Valid @RequestBody CurrencyRequest r) {
        save(new Currency(), r);
    }

    @PutMapping("/currencies/{id}")
    @PreAuthorize("hasAuthority('PLT.CURRENCY.EDIT')")
    void updateCurrency(@PathVariable long id, @Valid @RequestBody CurrencyRequest r) {
        save(currencies.findById(id).orElseThrow(ApiException::notFound), r);
    }

    @GetMapping("/categories")
    @PreAuthorize("hasAuthority('PLT.CATEGORY.VIEW')")
    PageResult<BusinessCategory> categories(@RequestParam Map<String, String> params) {
        return PageResult.of(categories.findAll(CATEGORIES.<BusinessCategory>where(params), CATEGORIES.page(params)), Function.identity());
    }

    @PostMapping("/categories")
    @PreAuthorize("hasAuthority('PLT.CATEGORY.CREATE')")
    void createCategory(@Valid @RequestBody CategoryRequest r) {
        save(new BusinessCategory(), r);
    }

    @PutMapping("/categories/{id}")
    @PreAuthorize("hasAuthority('PLT.CATEGORY.EDIT')")
    void updateCategory(@PathVariable long id, @Valid @RequestBody CategoryRequest r) {
        save(categories.findById(id).orElseThrow(ApiException::notFound), r);
    }

    @GetMapping("/menus")
    @PreAuthorize("hasAuthority('PLT.MENU.VIEW')")
    @Transactional(readOnly = true)
    public PageResult<MenuView> menus(@RequestParam Map<String, String> params) {
        List<MenuView> rows = new ArrayList<>();
        sections.findAll().forEach(s -> rows.add(new MenuView("section-" + s.getId(), "Section", s.getCode(),
                s.getName(), "", null, null, null, null, s.getSortOrder(), s.isActive())));
        modules.findAll().forEach(m -> rows.add(new MenuView("module-" + m.getId(), "Main menu", m.getCode(), m.getName(),
                m.getSection().getName(), "section-" + m.getSection().getId(), null, null, m.getIcon(), m.getSortOrder(), m.isActive())));
        subModules.findAll().forEach(s -> rows.add(new MenuView("sub-" + s.getId(), "Submenu", s.getCode(), s.getName(),
                s.getModule().getName(), "module-" + s.getModule().getId(), s.getGroupName(), s.getRoute(), null, s.getSortOrder(), s.isActive())));
        rows.sort(Comparator.comparing(MenuView::code));
        return Listing.inMemory(rows, params, r -> r.level() + " " + r.code() + " " + r.name() + " " + r.parent() + " " + r.groupName());
    }

    /** Choices for the menu form: where an entry can sit, which screens exist and which actions it can carry. */
    @GetMapping("/menu-options")
    @PreAuthorize("hasAuthority('PLT.MENU.VIEW')")
    @Transactional(readOnly = true)
    public Map<String, Object> menuOptions() {
        List<Map<String, String>> parents = new ArrayList<>();
        sections.findAll().forEach(s -> parents.add(Map.of("id", "section-" + s.getId(), "name", "Section: " + s.getName())));
        modules.findAll().stream().filter(m -> !m.isPlatformOnly()).forEach(m ->
                parents.add(Map.of("id", "module-" + m.getId(), "name", "Main menu: " + m.getName())));
        return Map.of(
                "parents", parents,
                "screens", subModules.findAll().stream().filter(s -> !s.getCode().startsWith("PLT") && !s.getCode().startsWith("X."))
                        .map(s -> Map.of("id", s.getRoute(), "name", s.getName() + " (" + s.getRoute() + ")")).toList());
    }

    /** A new section, main menu or submenu. A submenu gets its own permissions, to be given to roles. */
    @PostMapping("/menus")
    @PreAuthorize("hasAuthority('PLT.MENU.EDIT')")
    @CacheEvict(value = {"menuCatalogue", "rolePermissions"}, allEntries = true)
    @Transactional
    public void createMenu(@Valid @RequestBody MenuRequest r) {
        String code = "X." + UUID.randomUUID().toString().substring(0, 8).toUpperCase(Locale.ROOT);
        switch (String.valueOf(r.level())) {
            case "Section" -> {
                SectionModule s = new SectionModule();
                s.setCode(code);
                s.setName(r.name());
                s.setColor("#c4b5fd");
                s.setSortOrder(r.sortOrder());
                s.setActive(r.active());
                sections.save(s);
            }
            case "Main menu" -> {
                SystemModule m = new SystemModule();
                m.setSection(sections.findById(parent(r, "section-")).orElseThrow(ApiException::notFound));
                m.setCode(code);
                m.setName(r.name());
                m.setIcon(r.icon() == null ? "folder" : r.icon());
                m.setSortOrder(r.sortOrder());
                m.setActive(r.active());
                modules.save(m);
            }
            case "Submenu" -> {
                SystemModule m = modules.findById(parent(r, "module-")).filter(x -> !x.isPlatformOnly())
                        .orElseThrow(ApiException::notFound);
                SubModule s = new SubModule();
                s.setModule(m);
                s.setCode(code);
                s.setName(r.name());
                s.setRoute(route(r.route()));
                s.setGroupName(blank(r.groupName()));
                s.setSortOrder(r.sortOrder());
                s.setActive(r.active());
                subModules.save(s);
                Set<String> wanted = new HashSet<>(r.actions() == null ? Set.of() : r.actions());
                wanted.add("VIEW");
                actions.findAll().stream().filter(a -> wanted.contains(a.getCode())).forEach(a -> {
                    Permission p = new Permission();
                    p.setSubModule(s);
                    p.setSystemAction(a);
                    p.setName(code + "." + a.getCode());
                    p.setDisplayName(a.getName() + " " + r.name());
                    p.setModule(m.getName());
                    permissions.save(p);
                });
            }
            default -> throw ApiException.bad("Choose what to add");
        }
        logs.audit("CREATE", "Menu", code, null, Map.of("name", r.name(), "level", r.level()));
    }

    @PutMapping("/menus/{key}")
    @PreAuthorize("hasAuthority('PLT.MENU.EDIT')")
    @CacheEvict(value = {"menuCatalogue", "rolePermissions"}, allEntries = true)
    @Transactional
    public void updateMenu(@PathVariable String key, @Valid @RequestBody MenuRequest r) {
        String[] parts = key.split("-");
        long id = Long.parseLong(parts[1]);
        switch (parts[0]) {
            case "section" -> {
                SectionModule s = sections.findById(id).orElseThrow(ApiException::notFound);
                protect(s.getCode(), r);
                s.setName(r.name());
                s.setSortOrder(r.sortOrder());
                s.setActive(r.active());
            }
            case "module" -> {
                SystemModule m = modules.findById(id).orElseThrow(ApiException::notFound);
                protect(m.getCode(), r);
                m.setName(r.name());
                if (r.icon() != null) {
                    m.setIcon(r.icon());
                }
                m.setSortOrder(r.sortOrder());
                m.setActive(r.active());
            }
            case "sub" -> {
                SubModule s = subModules.findById(id).orElseThrow(ApiException::notFound);
                protect(s.getCode(), r);
                s.setName(r.name());
                s.setGroupName(blank(r.groupName()));
                // Only entries added here may be repointed; built-in screens keep their route.
                if (s.getCode().startsWith("X.")) {
                    s.setRoute(route(r.route()));
                }
                s.setSortOrder(r.sortOrder());
                s.setActive(r.active());
            }
            default -> throw ApiException.bad("Unknown menu level");
        }
        logs.audit("UPDATE", "Menu", key, null, r);
    }

    private static long parent(MenuRequest r, String prefix) {
        if (r.parentKey() == null || !r.parentKey().startsWith(prefix)) {
            throw ApiException.bad("Choose what it sits under: a " + (prefix.equals("section-") ? "section" : "main menu"));
        }
        return Long.parseLong(r.parentKey().substring(prefix.length()));
    }

    /** A screen of this application, or a secure web address. */
    private static String route(String route) {
        if (route == null || !route.matches("(/[a-z0-9/-]+)|(https://[^\\s\"'<>]+)")) {
            throw ApiException.bad("The link must be a screen path such as /m/products, or an https:// address");
        }
        return route;
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    /** Hiding the platform menu would lock the owner out of this very screen. */
    private static void protect(String code, MenuRequest r) {
        if (!r.active() && (code.startsWith("PLT") || code.equals("PLATFORM"))) {
            throw ApiException.bad("The platform menu cannot be switched off");
        }
    }

    private void save(Currency c, CurrencyRequest r) {
        c.setCode(r.code());
        c.setName(r.name());
        c.setSymbol(r.symbol());
        c.setDecimalPlaces(r.decimalPlaces());
        c.setActive(r.active());
        currencies.save(c);
        logs.audit("SAVE", "Currency", c.getId(), null, r);
    }

    private void save(BusinessCategory c, CategoryRequest r) {
        c.setName(r.name());
        c.setActive(r.active());
        categories.save(c);
        logs.audit("SAVE", "BusinessCategory", c.getId(), null, r);
    }
}
