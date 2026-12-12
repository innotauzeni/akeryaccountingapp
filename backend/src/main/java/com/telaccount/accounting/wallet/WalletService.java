package com.telaccount.accounting.wallet;

import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;

/** The balance an organisation holds with the system owner, in US dollars. Every change is written to a list that adds up to the balance. */
@Service
public class WalletService {
    private final JdbcClient jdbc;

    WalletService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public BigDecimal balance(long tenantId) {
        return jdbc.sql("select balance from tenant_wallet where tenant_id = ?").param(tenantId).query(BigDecimal.class).optional().orElse(BigDecimal.ZERO);
    }

    /** Adds money (a positive amount) or takes it away (a negative one). Taking away more than the balance is refused. */
    @Transactional(propagation = Propagation.REQUIRED)
    public BigDecimal change(long tenantId, String kind, BigDecimal amount, String description, String refType, Long refId, String by) {
        BigDecimal a = amount.setScale(4, RoundingMode.HALF_UP);
        if (a.signum() == 0) {
            throw ApiException.bad("The amount cannot be zero");
        }
        jdbc.sql("insert ignore into tenant_wallet (tenant_id, balance) values (?, 0)").param(tenantId).update();
        // the condition keeps two spends from using the same money
        if (jdbc.sql("update tenant_wallet set balance = balance + ?, updated_at = utc_timestamp(6) where tenant_id = ? and balance + ? >= 0")
                .params(a, tenantId, a).update() == 0) {
            throw ApiException.bad("The wallet does not hold enough: " + balance(tenantId).setScale(2, RoundingMode.HALF_UP).toPlainString() + " USD");
        }
        BigDecimal after = balance(tenantId);
        jdbc.sql("insert into wallet_txn (tenant_id, kind, amount, balance_after, description, ref_type, ref_id, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(tenantId, kind, a, after, description, refType, refId, by).update();
        return after;
    }

    /** The reference as the bank or the phone company prints it, without spaces, dashes or case, so a reference typed twice is found. */
    public static String key(String reference) {
        return reference == null ? "" : reference.toUpperCase(java.util.Locale.ROOT).replaceAll("[^A-Z0-9]", "");
    }
}
