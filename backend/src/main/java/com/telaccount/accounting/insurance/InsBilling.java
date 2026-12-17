package com.telaccount.accounting.insurance;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.setup.SystemAccounts;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.trade.application.TradeService;
import com.telaccount.accounting.trade.domain.TradeDocument;
import jakarta.persistence.EntityManager;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Turns premium into documents. The client is charged the premium plus stamp duty and levies; the commission is the broker's
 * income and everything else is owed to the insurer. A refund is the same split on a credit note, kept as negative figures
 * so that what is owed to the insurer nets off by itself.
 */
@Service
class InsBilling {
    record Settings(BigDecimal stampDutyPct, BigDecimal levyPct, int lapseDays, String note) {
    }

    private final JdbcClient jdbc;
    private final TradeService trade;
    private final PostingService posting;
    private final SystemAccounts accounts;
    private final EntityManager entities;

    InsBilling(JdbcClient jdbc, TradeService trade, PostingService posting, SystemAccounts accounts, EntityManager entities) {
        this.jdbc = jdbc;
        this.trade = trade;
        this.posting = posting;
        this.accounts = accounts;
        this.entities = entities;
    }

    Settings settings() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select stamp_duty_pct stampDutyPct, levy_pct levyPct, lapse_days lapseDays, note from ins_setting where company_id = ? and tenant_id = ?")
                .params(c.companyId(), c.tenantId()).query(Settings.class).optional().orElse(new Settings(BigDecimal.ZERO, BigDecimal.ZERO, 30, null));
    }

    BigDecimal levies(BigDecimal premium) {
        Settings s = settings();
        return premium.multiply(s.stampDutyPct().add(s.levyPct())).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
    }

    /** Charges (or, when credit, refunds) a premium. {@code premium} is positive either way. */
    void bill(Map<String, Object> policy, LocalDate period, BigDecimal premium, String kind, boolean credit, String what) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first");
        }
        accounts.ensureFor("INS_PREMIUMS_OWED");
        accounts.ensureFor("INS_COMMISSION");
        long owed = posting.account("INS_PREMIUMS_OWED"), earned = posting.account("INS_COMMISSION");
        BigDecimal commission = premium.multiply((BigDecimal) policy.get("commission_pct")).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
        BigDecimal levies = levies(premium);
        BigDecimal toInsurer = premium.subtract(commission).add(levies);
        BigDecimal share = policy.get("agent_id") == null ? BigDecimal.ZERO : commission.multiply(
                        jdbc.sql("select share_pct from ins_agent where id = ?").param(policy.get("agent_id")).query(BigDecimal.class).optional().orElse(BigDecimal.ZERO))
                .divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
        String text = what + " " + policy.get("number") + ": " + policy.get("insured");
        if (text.length() > 250) {
            text = text.substring(0, 250);
        }
        List<TradeService.Line> lines = new ArrayList<>();
        if (toInsurer.signum() > 0) {
            lines.add(new TradeService.Line(null, owed, text, BigDecimal.ONE, toInsurer, null, null));
        }
        if (commission.signum() > 0) {
            lines.add(new TradeService.Line(null, earned, "Brokerage on " + policy.get("number"), BigDecimal.ONE, commission, null, null));
        }
        if (lines.isEmpty()) {
            return;
        }
        LocalDate today = LocalDate.now();
        String base = jdbc.sql("select base_currency from company where id = ?").param(c.companyId()).query(String.class).single();
        Kind document = credit ? Kind.CREDIT_NOTE : Kind.INVOICE;
        TradeDocument made = trade.create(document, new TradeService.Draft(((Number) policy.get("client_id")).longValue(), today, today, base, null, false,
                (String) policy.get("number"), "Insurance: " + what, null, lines));
        trade.post(document, made.getId());
        entities.flush();
        BigDecimal sign = credit ? BigDecimal.ONE.negate() : BigDecimal.ONE;
        jdbc.sql("insert into ins_premium (policy_id, period_from, premium, commission, invoice_id, kind, is_credit, levies, agent_share) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
                .params(policy.get("id"), period, premium.multiply(sign), commission.multiply(sign), made.getId(), kind, credit, levies.multiply(sign), share.multiply(sign)).update();
    }

    /** The part of the latest billed period still to run on a day, as a fraction between 0 and 1, with that period's premium. */
    Optional<Map.Entry<BigDecimal, BigDecimal>> unexpired(Map<String, Object> policy, LocalDate day) {
        Optional<Map<String, Object>> last = jdbc.sql("select period_from, premium from ins_premium where policy_id = ? and not is_credit and kind = 'PREMIUM' and period_from <= ? order by period_from desc, id desc limit 1")
                .params(policy.get("id"), day).query().listOfRows().stream().findFirst();
        if (last.isEmpty()) {
            return Optional.empty();
        }
        LocalDate from = ((java.sql.Date) last.get().get("period_from")).toLocalDate();
        LocalDate to = switch ((String) policy.get("frequency")) {
            case "MONTHLY" -> from.plusMonths(1);
            case "QUARTERLY" -> from.plusMonths(3);
            case "ANNUAL" -> from.plusYears(1);
            default -> ((java.sql.Date) policy.get("end_on")).toLocalDate();
        };
        long whole = Math.max(1, ChronoUnit.DAYS.between(from, to)), left = Math.max(0, Math.min(whole, ChronoUnit.DAYS.between(day, to)));
        if (left == 0) {
            return Optional.empty();
        }
        return Optional.of(Map.entry(BigDecimal.valueOf(left).divide(BigDecimal.valueOf(whole), 8, RoundingMode.HALF_UP), (BigDecimal) last.get().get("premium")));
    }

    void event(long policy, Long claim, String kind, String detail) {
        jdbc.sql("insert into ins_event (policy_id, claim_id, kind, detail, actor, at) values (?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(policy, claim, kind, detail == null ? null : detail.length() > 500 ? detail.substring(0, 500) : detail, RequestContext.get().actor())).update();
    }

    Map<String, Object> policy(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select * from ins_policy where id = ? and company_id = ? and tenant_id = ? for update").params(id, c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }
}
