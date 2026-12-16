package com.telaccount.accounting.identity.application;

import com.telaccount.accounting.identity.domain.Role;
import com.telaccount.accounting.identity.infrastructure.RolePermissionRepository;
import com.telaccount.accounting.identity.infrastructure.RoleRepository;
import com.telaccount.accounting.menu.MenuCatalogue;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Set;

@Service
public class PermissionService {
    private final RoleRepository roles;
    private final RolePermissionRepository rolePermissions;
    private final MenuCatalogue catalogue;
    private final com.telaccount.accounting.platform.billing.Licence licence;
    private volatile java.util.Map<String, String> moduleByItem;

    PermissionService(RoleRepository roles, RolePermissionRepository rolePermissions, MenuCatalogue catalogue, com.telaccount.accounting.platform.billing.Licence licence) {
        this.licence = licence;
        this.roles = roles;
        this.rolePermissions = rolePermissions;
        this.catalogue = catalogue;
    }

    /** Role ids are unique across tenants, and callers only pass ids read from tenant filtered rows. */
    @Cacheable("rolePermissions")
    @Transactional(readOnly = true)
    public Set<String> ofRole(Long roleId) {
        return roles.findById(roleId).map(this::resolve).orElse(Set.of());
    }

    public Set<String> resolve(Role role) {
        return role.isSystemRole() ? subscriberPermissions() : Set.copyOf(rolePermissions.grantedNames(role.getId()));
    }

    /** What an organisation may use of what its role grants: the modules its licence does not cover are taken out, so they vanish from the menu and the API refuses them. */
    public Set<String> licensed(long tenantId, Set<String> granted) {
        return licence.licensed(tenantId, granted, this::moduleOf);
    }

    private String moduleOf(String permission) {
        java.util.Map<String, String> map = moduleByItem;
        if (map == null) {
            map = new java.util.HashMap<>();
            for (var section : catalogue.sections()) {
                for (var module : section.modules()) {
                    for (var item : module.items()) {
                        map.put(item.code(), module.code());
                    }
                }
            }
            moduleByItem = map;
        }
        int dot = permission.lastIndexOf('.');
        return dot < 0 ? null : map.get(permission.substring(0, dot));
    }

    public Set<String> subscriberPermissions() {
        return MenuCatalogue.names(catalogue.forSubscribers(catalogue.sections()));
    }

    public Set<String> everyPermission() {
        return MenuCatalogue.names(catalogue.sections());
    }
}
