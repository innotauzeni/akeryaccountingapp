package com.telaccount.accounting.platform.logging;

import com.telaccount.accounting.platform.context.RequestContext;
import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Entity
@Table(name = "page_visit_log")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class PageVisitLog extends ClientLog {
    private Long companyId;
    private Long branchId;
    private String route;
    private Long durationMs;

    PageVisitLog(RequestContext c, String route, Long durationMs) {
        stamp(c);
        this.companyId = c.companyId();
        this.branchId = c.branchId();
        this.route = route;
        this.durationMs = durationMs;
    }
}
