package com.telaccount.accounting.identity.application;

import com.telaccount.accounting.identity.infrastructure.AppUserRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/**
 * Creates the first system owner from configuration (environment or the git-ignored config/application.yml).
 * Nothing about the owner is written in the source code, and an existing owner is never overwritten.
 */
@Component
class SystemOwnerBootstrap implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(SystemOwnerBootstrap.class);
    private final AppUserRepository users;
    private final SignupService signups;
    private final String email;
    private final String username;
    private final String fullName;
    private final String password;
    private final String currency;

    SystemOwnerBootstrap(AppUserRepository users, SignupService signups,
                         @Value("${app.system-owner.email:}") String email,
                         @Value("${app.system-owner.username:}") String username,
                         @Value("${app.system-owner.full-name:System Owner}") String fullName,
                         @Value("${app.system-owner.password:}") String password,
                         @Value("${app.system-owner.currency:USD}") String currency) {
        this.users = users;
        this.signups = signups;
        this.email = email;
        this.username = username;
        this.fullName = fullName;
        this.password = password;
        this.currency = currency;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (email.isBlank() || password.isBlank() || users.existsBySystemOwnerTrue()) {
            return;
        }
        try {
            signups.signup(new SignupService.Signup("Platform", "Platform Administration", currency, null,
                    fullName, username.isBlank() ? null : username, email, password, true));
            log.info("System owner account created");
        } finally {
            RequestContext.clear();
        }
    }
}
