package com.telaccount.accounting.platform.logging;

import com.telaccount.accounting.platform.context.RequestContext;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;

/** One sign-in attempt: SUCCESS, FAILED or BLOCKED. */
@Entity
@Table(name = "login_history")
@Getter
@Setter
@NoArgsConstructor
public class LoginHistory extends ClientLog {
    private String event;
    private String identifier;
    private Instant lastActivityAt;
    private Instant logoutAt;
    private String logoutReason;
    private String deviceType;
    private String deviceModel;
    private String browser;
    private String os;
    @JdbcTypeCode(SqlTypes.JSON)
    private String deviceDetails;
    @Column(columnDefinition = "char(64)")
    private String fingerprint;
    private String forwardedFor;
    private String city;
    private String region;
    private String country;
    private String isp;
    private Integer accuracy;
    private String locationSource;
    private boolean newDevice;
    private boolean newLocation;

    public LoginHistory(RequestContext c, String event) {
        stamp(c);
        this.event = event;
    }

    public void session(Long sessionId) {
        sessionId(sessionId);
    }
}
