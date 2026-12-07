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

    PermissionService(RoleRepository roles, RolePermissionRepository rolePermissions, MenuCatalogue catalogue) {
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

    public Set<String> subscriberPermissions() {
        return MenuCatalogue.names(catalogue.forSubscribers(catalogue.sections()));
    }

    public Set<String> everyPermission() {
        return MenuCatalogue.names(catalogue.sections());
    }
}
