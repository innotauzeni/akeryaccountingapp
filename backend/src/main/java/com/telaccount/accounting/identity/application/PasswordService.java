package com.telaccount.accounting.identity.application;

import com.telaccount.accounting.identity.domain.AppUser;
import com.telaccount.accounting.identity.infrastructure.AppUserRepository;
import com.telaccount.accounting.identity.infrastructure.UserSessionRepository;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Objects;

/** The one place a password is checked and stored. */
@Service
public class PasswordService {
    private final AppUserRepository users;
    private final UserSessionRepository sessions;
    private final PasswordEncoder encoder;

    PasswordService(AppUserRepository users, UserSessionRepository sessions, PasswordEncoder encoder) {
        this.users = users;
        this.sessions = sessions;
        this.encoder = encoder;
    }

    public String hash(String password) {
        if (password == null || password.length() < 10 || password.length() > 72) {
            throw ApiException.bad("The password must have 10 to 72 characters");
        }
        return encoder.encode(password);
    }

    /** Also unlocks the account and signs the user out everywhere else. */
    @Transactional
    public void set(AppUser user, String password, Long keepSessionId) {
        user.setPasswordHash(hash(password));
        user.setLockedUntil(null);
        user.setFailedLogins(0);
        users.save(user);
        sessions.findByUserIdAndRevokedFalse(user.getId()).stream()
                .filter(s -> !Objects.equals(s.getId(), keepSessionId))
                .forEach(s -> s.setRevoked(true));
    }
}
