package com.telaccount.accounting.inventory;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.trade.application.PostingService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * Stock and money moving between branches. The sender dispatches (it leaves their books into a clearing account) and
 * the receiver confirms (it moves from clearing into theirs). Until then it is "in transit".
 */
@RestController
@Transactional
class TransferController {
    enum Type {
        stock("TRANSFER", "STOCK_TRANSFER", "INV.TRANSFER", "STOCK_TRANSFER", "INVENTORY"),
        money("MONEY", "MONEY_TRANSFER", "CSH.BRANCH", "CASH_TRANSFER", null);

        final String kind, documentType, permission, clearing, asset;

        Type(String kind, String documentType, String permission, String clearing, String asset) {
            this.kind = kind;
            this.documentType = documentType;
            this.permission = permission;
            this.clearing = clearing;
            this.asset = asset;
        }
    }

    record Line(@NotNull Long productId, @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal quantity) {
    }

    record SendRequest(@NotNull LocalDate date, @NotNull Long toBranchId, @NotBlank @Size(max = 250) String reason,
                       @Size(max = 500) List<@Valid Line> lines, Long accountId, String currencyCode,
                       @Positive BigDecimal exchangeRate, @Positive @Digits(integer = 12, fraction = 4) BigDecimal amount) {
    }

    record Arrived(@NotNull Long lineId, @NotNull @PositiveOrZero BigDecimal quantity) {
    }

    record ReceiveRequest(@NotNull LocalDate date, Long accountId, List<@Valid Arrived> lines) {
    }

    record OnDate(@NotNull LocalDate date) {
    }

    record Row(long id, String number, String date, long fromBranchId, String fromBranch, long toBranchId, String toBranch,
               String reason, String currencyCode, BigDecimal amount, BigDecimal value, String status, String receivedDate) {
    }

    record LineView(long id, String product, BigDecimal quantity, BigDecimal value, BigDecimal received) {
    }

    record Entry(String journal, String date, String branch, String account, BigDecimal debit, BigDecimal credit) {
    }

    record ReportRow(String type, Long id, String number, String date, String from, String to, BigDecimal value, String status,
                     String receivedDate, String journals) {
    }

    private final JdbcClient jdbc;
    private final StockService stock;
    private final JournalService journals;
    private final PostingService posting;
    private final NumberingService numbering;
    private final LogService logs;
    private final jakarta.persistence.EntityManager entities;

    TransferController(JdbcClient jdbc, StockService stock, JournalService journals, PostingService posting,
                       NumberingService numbering, LogService logs, jakarta.persistence.EntityManager entities) {
        this.jdbc = jdbc;
        this.stock = stock;
        this.journals = journals;
        this.posting = posting;
        this.numbering = numbering;
        this.logs = logs;
        this.entities = entities;
    }

    @GetMapping("/api/transfers/{type:stock|money}/options")
    public Map<String, Object> options(@PathVariable Type type) {
        allow(type, "VIEW");
        RequestContext c = RequestContext.get();
        return Map.of(
                "baseCurrency", baseCurrency(),
                "currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows(),
                "branches", jdbc.sql("select id, name from branch where company_id = ? and tenant_id = ? and not is_deleted order by name")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "products", jdbc.sql("""
                                select id, concat(code, ' ', name) name from product
                                where company_id = ? and tenant_id = ? and track_stock and active and not is_deleted order by name""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "accounts", jdbc.sql("""
                                select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ?
                                and account_type = 'ASSET' and postable and active and not is_deleted order by code""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    /** direction: out = sent by the selected branch, in = coming to it, empty = both. */
    @GetMapping("/api/transfers/{type:stock|money}")
    public PageResult<Row> list(@PathVariable Type type, @RequestParam Map<String, String> params) {
        allow(type, "VIEW");
        Long branch = RequestContext.get().branchId();
        String direction = params.getOrDefault("direction", ""), status = params.getOrDefault("f_status", "");
        List<Row> rows = rows(type.kind).stream()
                .filter(r -> branch == null || switch (direction) {
                    case "out" -> r.fromBranchId() == branch;
                    case "in" -> r.toBranchId() == branch;
                    default -> true;
                })
                .filter(r -> status.isBlank() || r.status().equals(status)).toList();
        return Listing.inMemory(rows, params, r -> r.number() + " " + r.reason() + " " + r.fromBranch() + " " + r.toBranch());
    }

    @GetMapping("/api/transfers/{type:stock|money}/{id}")
    public Map<String, Object> one(@PathVariable Type type, @PathVariable long id) {
        if (!RequestContext.get().permissions().contains("RPT.TRANSFER.VIEW")) {
            allow(type, "VIEW");
        }
        Row row = rows(type.kind).stream().filter(r -> r.id() == id).findFirst().orElseThrow(ApiException::notFound);
        return Map.of("transfer", row, "lines", lines(id), "entries", entries("""
                select journal_id from stock_document where id = :id union select to_journal_id from stock_document where id = :id""", id));
    }

    @PostMapping("/api/transfers/{type:stock|money}")
    public Map<String, Long> send(@PathVariable Type type, @Valid @RequestBody SendRequest r) {
        allow(type, "CREATE");
        RequestContext c = RequestContext.get();
        long from = branch();
        if (r.toBranchId() == from || jdbc.sql("select count(*) from branch where id = ? and company_id = ? and tenant_id = ? and not is_deleted")
                .params(r.toBranchId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose another branch to send to");
        }
        String number = numbering.next(numbering.sequence(c.companyId(), from, type.documentType), from, r.date());
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into stock_document (tenant_id, company_id, branch_id, kind, document_number, document_date, to_branch_id,
                          reason, status, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, 'SENT', ?, utc_timestamp(6))""")
                .params(c.tenantId(), c.companyId(), from, type.kind, number, r.date(), r.toBranchId(), r.reason(), c.actor())
                .update(key);
        long id = key.getKey().longValue();
        String text = text(number + " " + r.reason());
        Long journal;
        BigDecimal value;
        if (type == Type.stock) {
            if (r.lines() == null || r.lines().isEmpty()) {
                throw ApiException.bad("Add what you are sending");
            }
            var source = new StockService.Source(type.documentType, id, number, r.date());
            value = BigDecimal.ZERO;
            for (Line line : r.lines()) {
                requireStocked(line.productId());
                BigDecimal cost = stock.issue(from, line.productId(), line.quantity(), source);
                jdbc.sql("insert into stock_transfer_line (document_id, product_id, quantity, stock_value) values (?, ?, ?, ?)")
                        .params(id, line.productId(), line.quantity(), cost).update();
                value = value.add(cost);
            }
            journal = post(from, r.date(), baseCurrency(), BigDecimal.ONE, text, number,
                    posting.account(type.clearing), posting.account(type.asset), value, value);
        } else {
            if (r.accountId() == null || r.amount() == null || r.currencyCode() == null) {
                throw ApiException.bad("Choose the account, currency and amount");
            }
            requireMoney(r.accountId());
            BigDecimal rate = rate(r.currencyCode(), r.exchangeRate(), r.date());
            BigDecimal amount = r.amount().setScale(posting.decimals(r.currencyCode()), RoundingMode.HALF_UP);
            value = amount.multiply(rate).setScale(posting.decimals(baseCurrency()), RoundingMode.HALF_UP);
            journal = post(from, r.date(), r.currencyCode(), rate, text, number,
                    posting.account(type.clearing), r.accountId(), amount, value);
            jdbc.sql("update stock_document set from_account_id = ?, currency_code = ?, amount = ?, exchange_rate = ? where id = ?")
                    .params(r.accountId(), r.currencyCode(), amount, rate, id).update();
        }
        entities.flush();
        jdbc.sql("update stock_document set base_total = ?, journal_id = ? where id = ?").params(Arrays.asList(value, journal, id)).update();
        logs.audit("SEND", type.documentType, id, null, r);
        return Map.of("id", id);
    }

    @PostMapping("/api/transfers/{type:stock|money}/{id}/receive")
    public void receive(@PathVariable Type type, @PathVariable long id, @Valid @RequestBody ReceiveRequest r) {
        allow(type, "RECEIVE");
        Pending p = claim(type, id, "RECEIVED");
        long here = branch();
        if (p.toBranchId() != here) {
            throw ApiException.bad("Switch to the branch it was sent to before receiving it");
        }
        if (r.date().isBefore(p.documentDate())) {
            throw ApiException.bad("It cannot arrive before it was sent");
        }
        String text = text(p.number() + " received");
        Long journal;
        if (type == Type.stock) {
            journal = receiveStock(p, id, here, r, text);
        } else {
            if (r.accountId() == null) {
                throw ApiException.bad("Choose the account the money arrived in");
            }
            requireMoney(r.accountId());
            journal = post(here, r.date(), p.currencyCode(), p.exchangeRate(), text, p.number(),
                    r.accountId(), posting.account(type.clearing), p.amount(), p.baseTotal());
            jdbc.sql("update stock_document set to_account_id = ? where id = ?").params(r.accountId(), id).update();
        }
        entities.flush();
        jdbc.sql("update stock_document set to_journal_id = ?, received_date = ?, received_by = ? where id = ?")
                .params(Arrays.asList(journal, r.date(), RequestContext.get().actor(), id)).update();
        logs.audit("RECEIVE", type.documentType, id, null, r);
    }

    /** Anything that did not arrive is written off at the receiving branch. */
    private Long receiveStock(Pending p, long id, long here, ReceiveRequest r, String text) {
        Map<Long, BigDecimal> arrived = new HashMap<>();
        if (r.lines() != null) {
            r.lines().forEach(l -> arrived.put(l.lineId(), l.quantity()));
        }
        var source = new StockService.Source(Type.stock.documentType, id, p.number(), r.date());
        int scale = posting.decimals(baseCurrency());
        BigDecimal in = BigDecimal.ZERO, missing = BigDecimal.ZERO;
        record Sent(long id, long productId, BigDecimal quantity, BigDecimal stockValue) {
        }
        for (Sent line : jdbc.sql("select id, product_id, quantity, stock_value from stock_transfer_line where document_id = ?")
                .param(id).query(Sent.class).list()) {
            // Not mentioned means it all arrived.
            BigDecimal quantity = arrived.getOrDefault(line.id(), line.quantity());
            if (quantity.compareTo(line.quantity()) > 0) {
                throw ApiException.bad("You cannot receive more than was sent");
            }
            BigDecimal value = line.stockValue().multiply(quantity).divide(line.quantity(), scale, RoundingMode.HALF_UP);
            if (quantity.signum() > 0) {
                stock.receive(here, line.productId(), quantity, value, source);
            }
            jdbc.sql("update stock_transfer_line set received = ? where id = ?").params(quantity, line.id()).update();
            in = in.add(value);
            missing = missing.add(line.stockValue().subtract(value));
        }
        BigDecimal total = in.add(missing), zero = BigDecimal.ZERO;
        if (total.signum() == 0) {
            return null;
        }
        List<SystemLine> entries = new ArrayList<>();
        if (in.signum() > 0) {
            entries.add(new SystemLine(posting.account("INVENTORY"), text, in, zero, in, zero));
        }
        if (missing.signum() > 0) {
            entries.add(new SystemLine(posting.account("STOCK_ADJUSTMENT"), text, missing, zero, missing, zero));
        }
        entries.add(new SystemLine(posting.account(Type.stock.clearing), text, zero, total, zero, total));
        return journals.postSystem("INV", here, r.date(), baseCurrency(), BigDecimal.ONE, text, p.number(), entries).getId();
    }

    /** The sender takes it back, or the receiver refuses it. Only while it is still in transit. */
    @PostMapping("/api/transfers/{type:stock|money}/{id}/cancel")
    public void cancel(@PathVariable Type type, @PathVariable long id, @Valid @RequestBody OnDate body) {
        allow(type, "REVERSE");
        Pending p = claim(type, id, "CANCELLED");
        long here = branch();
        if (here != p.branchId() && here != p.toBranchId()) {
            throw ApiException.bad("Only the sending or receiving branch can cancel it");
        }
        if (type == Type.stock) {
            stock.reverse(type.documentType, id, body.date());
        }
        if (p.journalId() != null) {
            journals.reverseSystem(p.journalId(), body.date());
        }
        logs.audit("REVERSE", type.documentType, id, null, null);
    }

    // ---- report

    @GetMapping("/api/reports/transfers")
    public Map<String, Object> report(@RequestParam LocalDate from, @RequestParam LocalDate to,
                                      @RequestParam(required = false) String type) {
        if (!RequestContext.get().permissions().contains("RPT.TRANSFER.VIEW")) {
            throw ApiException.forbidden("You do not have permission for this action");
        }
        RequestContext c = RequestContext.get();
        List<ReportRow> rows = jdbc.sql("""
                        select * from (
                          select if(d.kind = 'MONEY', 'Branch money', 'Branch stock') type, d.id, d.document_number number,
                                 cast(d.document_date as char) date, b.name `from`, t.name `to`, d.base_total value, d.status,
                                 cast(d.received_date as char) received_date,
                                 concat_ws(', ', j.journal_number, k.journal_number) journals
                          from stock_document d join branch b on b.id = d.branch_id join branch t on t.id = d.to_branch_id
                          left join journal j on j.id = d.journal_id left join journal k on k.id = d.to_journal_id
                          where d.kind in ('TRANSFER', 'MONEY') and d.company_id = :company and d.tenant_id = :tenant
                            and d.document_date between :from and :to and (:branch is null or d.branch_id = :branch or d.to_branch_id = :branch)
                          union all
                          select 'Internal (bank/cash)', d.id, d.document_number, cast(d.document_date as char),
                                 concat(a.code, ' ', a.name), concat(x.code, ' ', x.name), round(d.total * d.exchange_rate, 2), d.status,
                                 null, j.journal_number
                          from cash_document d join account a on a.id = d.account_id join account x on x.id = d.to_account_id
                          left join journal j on j.id = d.journal_id
                          where d.kind = 'TRANSFER' and not d.is_deleted and d.company_id = :company and d.tenant_id = :tenant
                            and d.document_date between :from and :to and (:branch is null or d.branch_id = :branch)
                        ) r order by r.date desc, r.number desc""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .param("from", from).param("to", to).query(ReportRow.class).list()
                .stream().filter(r -> type == null || type.isBlank() || r.type().equals(type)).toList();
        return Map.of("rows", rows,
                "total", sum(rows.stream().filter(r -> !r.status().equals("CANCELLED"))),
                "inTransit", sum(rows.stream().filter(r -> r.status().equals("SENT"))));
    }

    private static BigDecimal sum(java.util.stream.Stream<ReportRow> rows) {
        return rows.map(ReportRow::value).reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    // ---- helpers

    private record Pending(String number, long branchId, long toBranchId, LocalDate documentDate, Long journalId,
                           String currencyCode, BigDecimal amount, BigDecimal exchangeRate, BigDecimal baseTotal) {
    }

    /** Changing the status first means two people cannot both act on the same transfer. */
    private Pending claim(Type type, long id, String newStatus) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("update stock_document set status = ? where id = ? and kind = ? and company_id = ? and tenant_id = ? and status = 'SENT'")
                .params(newStatus, id, type.kind, c.companyId(), c.tenantId()).update() == 0) {
            throw ApiException.bad("Only a transfer that is still in transit can be changed");
        }
        return jdbc.sql("""
                        select document_number, branch_id, to_branch_id, document_date, journal_id, currency_code, amount,
                               exchange_rate, base_total from stock_document where id = ?""")
                .param(id)
                .query((rs, i) -> new Pending(rs.getString(1), rs.getLong(2), rs.getLong(3), rs.getObject(4, LocalDate.class),
                        rs.getObject(5, Long.class), rs.getString(6), rs.getBigDecimal(7), rs.getBigDecimal(8), rs.getBigDecimal(9)))
                .single();
    }

    private List<Row> rows(String kind) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select d.id, d.document_number number, cast(d.document_date as char) date, d.branch_id from_branch_id,
                               b.name from_branch, d.to_branch_id, t.name to_branch, d.reason, d.currency_code, d.amount, d.base_total value,
                               d.status, cast(d.received_date as char) received_date
                        from stock_document d join branch b on b.id = d.branch_id join branch t on t.id = d.to_branch_id
                        where d.kind = :kind and d.company_id = :company and d.tenant_id = :tenant
                          and (:branch is null or d.branch_id = :branch or d.to_branch_id = :branch)
                        order by d.id desc limit 2000""")
                .param("kind", kind).param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .query(Row.class).list();
    }

    private List<LineView> lines(long id) {
        return jdbc.sql("""
                        select l.id, concat(p.code, ' ', p.name) product, l.quantity, l.stock_value value, l.received
                        from stock_transfer_line l join product p on p.id = l.product_id where l.document_id = ? order by l.id""")
                .param(id).query(LineView.class).list();
    }

    /** The ledger lines a transfer produced, including reversals of them. */
    private List<Entry> entries(String journalIds, long id) {
        return jdbc.sql("""
                        select j.journal_number journal, cast(j.journal_date as char) date, b.name branch, concat(a.code, ' ', a.name) account,
                               l.base_debit debit, l.base_credit credit
                        from journal j join journal_line l on l.journal_id = j.id join account a on a.id = l.account_id
                        join branch b on b.id = j.branch_id
                        where j.tenant_id = :tenant and (j.id in (%s) or j.reversal_of_id in (%s))
                        order by j.id, l.line_no""".formatted(journalIds, journalIds))
                .param("tenant", RequestContext.get().tenantId()).param("id", id).query(Entry.class).list();
    }

    private Long post(long branch, LocalDate date, String currency, BigDecimal rate, String text, String reference,
                      Long debit, Long credit, BigDecimal amount, BigDecimal base) {
        if (base.signum() == 0) {
            return null;
        }
        BigDecimal zero = BigDecimal.ZERO;
        return journals.postSystem("INV", branch, date, currency, rate, text, reference, List.of(
                new SystemLine(debit, text, amount, zero, base, zero),
                new SystemLine(credit, text, zero, amount, zero, base))).getId();
    }

    private BigDecimal rate(String currency, BigDecimal given, LocalDate date) {
        if (currency.equals(baseCurrency())) {
            return BigDecimal.ONE;
        }
        RequestContext c = RequestContext.get();
        return given != null ? given : jdbc.sql("""
                        select rate from exchange_rate where company_id = ? and tenant_id = ? and currency_code = ?
                        and rate_date <= ? and not is_deleted order by rate_date desc limit 1""")
                .params(c.companyId(), c.tenantId(), currency, date).query(BigDecimal.class).optional()
                .orElseThrow(() -> ApiException.bad("No exchange rate for " + currency + " on " + date));
    }

    private void requireMoney(long account) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("""
                        select count(*) from account where id = ? and company_id = ? and tenant_id = ? and account_type = 'ASSET'
                        and postable and active and not is_deleted""")
                .params(account, c.companyId(), c.tenantId()).query(Long.class).single() == 0
                || account == posting.account("CASH_TRANSFER")) {
            throw ApiException.bad("Choose a bank or cash account");
        }
    }

    private void requireStocked(long product) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from product where id = ? and company_id = ? and tenant_id = ? and track_stock and not is_deleted")
                .params(product, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose products that have stock tracking on");
        }
    }

    private static String text(String s) {
        return s.length() > 250 ? s.substring(0, 250) : s;
    }

    private static void allow(Type type, String action) {
        if (!RequestContext.get().permissions().contains(type.permission + "." + action)) {
            throw ApiException.forbidden("You do not have permission for this action");
        }
    }

    private String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId())
                .query(String.class).single();
    }

    private static long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        return branch;
    }
}
