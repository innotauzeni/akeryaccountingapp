package com.telaccount.accounting.school;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.transport.TransportLists;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.*;

/**
 * Which account each kind of school fee goes to. Boarding, trips and examination fees are not the same as tuition: boarding and trips are income of their own, and
 * examination fees are collected for the examining board and are owed to it until paid over, so they go to a liability account. The school can send any kind of fee to
 * any income or liability account; until it does, the usual one is used.
 */
@Service
@RestController
@RequestMapping("/api/school/fee-accounts")
@Transactional
public class SchoolAccounts {
    record Row(String id, String feeType, String feeTypeName, Long accountId, String account, boolean usual) {
    }

    record Choose(@NotNull Long accountId) {
    }

    /** A kind of fee that is not in the school's list of fees but has an account of its own: trips and excursions. */
    static final Map<String, String> EXTRA = Map.of("TRIP", "Trip fees");

    private final JdbcClient jdbc;
    private final PostingService posting;
    private final TransportLists lists;
    private final LogService logs;

    SchoolAccounts(JdbcClient jdbc, PostingService posting, TransportLists lists, LogService logs) {
        this.jdbc = jdbc;
        this.posting = posting;
        this.lists = lists;
        this.logs = logs;
    }

    /** The account a fee of this kind is posted to: the one the school chose, else the usual one. */
    public long account(String feeType) {
        RequestContext c = RequestContext.get();
        Long chosen = feeType == null ? null : jdbc.sql("select account_id from school_fee_account where company_id = ? and fee_type = ?").params(c.companyId(), feeType).query(Long.class).optional().orElse(null);
        return chosen != null ? chosen : posting.account(usualKey(feeType));
    }

    static String usualKey(String feeType) {
        return "BOARDING".equals(feeType) ? "SCHOOL_BOARDING" : "EXAM".equals(feeType) ? "SCHOOL_EXAM_FEES" : "TRIP".equals(feeType) ? "SCHOOL_TRIP_FEES" : "SCHOOL_FEES";
    }

    @GetMapping
    @PreAuthorize("hasAuthority('SCH.FEEACC.VIEW')")
    List<Row> rows() {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> types = new ArrayList<>(lists.options("FEE_TYPE"));
        EXTRA.forEach((code, name) -> {
            if (types.stream().noneMatch(t -> code.equals(t.get("id")))) {
                types.add(Map.of("id", code, "name", name));
            }
        });
        Map<String, Long> chosen = new HashMap<>();
        jdbc.sql("select fee_type, account_id from school_fee_account where company_id = ?").param(c.companyId()).query().listOfRows().forEach(r -> chosen.put((String) r.get("fee_type"), ((Number) r.get("account_id")).longValue()));
        List<Row> out = new ArrayList<>();
        for (Map<String, Object> t : types) {
            String code = (String) t.get("id");
            long account = chosen.containsKey(code) ? chosen.get(code) : posting.account(usualKey(code));
            String name = jdbc.sql("select concat(code, ' ', name) from account where id = ?").param(account).query(String.class).optional().orElse("");
            out.add(new Row(code, code, (String) t.get("name"), account, name, !chosen.containsKey(code)));
        }
        return out;
    }

    @PutMapping("/{feeType}")
    @PreAuthorize("hasAuthority('SCH.FEEACC.EDIT')")
    void choose(@PathVariable String feeType, @Valid @RequestBody Choose r) {
        RequestContext c = RequestContext.get();
        if (rows().stream().noneMatch(row -> row.feeType().equals(feeType))) {
            throw ApiException.notFound();
        }
        if (jdbc.sql("select count(*) from account where id = ? and company_id = ? and tenant_id = ? and active and postable and not is_deleted and account_type in ('INCOME', 'LIABILITY')")
                .params(r.accountId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose an income or liability account of yours that can be posted to");
        }
        jdbc.sql("insert into school_fee_account (company_id, tenant_id, fee_type, account_id) values (?, ?, ?, ?) on duplicate key update account_id = values(account_id)").params(c.companyId(), c.tenantId(), feeType, r.accountId()).update();
        logs.audit("UPDATE", "SchoolFeeAccount", feeType, null, r);
    }
}
