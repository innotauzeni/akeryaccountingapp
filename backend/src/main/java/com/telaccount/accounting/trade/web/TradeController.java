package com.telaccount.accounting.trade.web;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PaymentService;
import com.telaccount.accounting.trade.application.TradeService;
import com.telaccount.accounting.trade.domain.*;
import com.telaccount.accounting.trade.infrastructure.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api")
class TradeController {
    private static final Listing DOCUMENTS = Listing.of("documentNumber,reference,notes", "status,partyId,currencyCode",
            "documentNumber,documentDate,dueDate,baseTotal,status");
    private static final Listing PAYMENTS = Listing.of("paymentNumber,reference", "status,partyId",
            "paymentNumber,paymentDate,amount");

    record LineRequest(Long productId, Long accountId, @NotBlank @Size(max = 250) String description,
                       @NotNull @Digits(integer = 10, fraction = 4) BigDecimal quantity,
                       @NotNull @Digits(integer = 12, fraction = 4) BigDecimal unitPrice,
                       @Digits(integer = 3, fraction = 4) BigDecimal discountPercent, Long taxCodeId, Long costCentreId) {
    }

    record DocumentRequest(@NotNull Long partyId, @NotNull LocalDate documentDate, LocalDate dueDate,
                           @NotBlank String currencyCode, BigDecimal exchangeRate, boolean taxInclusive,
                           @Size(max = 60) String reference, @Size(max = 500) String notes, Long originalDocumentId,
                           @NotNull @Size(max = 500) List<@Valid LineRequest> lines, Long warehouseId) {
        TradeService.Draft draft() {
            return new TradeService.Draft(partyId, documentDate, dueDate, currencyCode, exchangeRate, taxInclusive,
                    reference, notes, originalDocumentId, lines.stream().map(l -> new TradeService.Line(l.productId(), l.accountId(), l.description(),
                            l.quantity(), l.unitPrice(), l.discountPercent(), l.taxCodeId(), l.costCentreId())).toList(), warehouseId);
        }
    }

    record Row(Long id, String number, LocalDate date, LocalDate dueDate, Long partyId, String party,
               String currencyCode, BigDecimal total, BigDecimal outstanding, String status, String fiscal) {
    }

    record LineView(Long productId, Long accountId, String description, BigDecimal quantity, BigDecimal unitPrice,
                    BigDecimal discountPercent, Long taxCodeId, BigDecimal net, BigDecimal tax, Long costCentreId,
                    String productCode, String taxCode, BigDecimal taxRate) {
    }

    record Detail(Row document, BigDecimal exchangeRate, boolean taxInclusive, String reference, String notes,
                  BigDecimal netTotal, BigDecimal taxTotal, BigDecimal baseTotal, boolean needsApproval,
                  Long journalId, Long originalDocumentId, List<LineView> lines, Long warehouseId, String partyCode, String originalNumber) {
    }

    record OnDate(@NotNull LocalDate date) {
    }

    record AllocationRequest(@NotNull Long documentId, @NotNull BigDecimal amount) {
    }

    record PaymentRequest(@NotNull Long partyId, @NotNull Long bankAccountId, @NotNull LocalDate paymentDate,
                          @NotBlank String currencyCode, BigDecimal exchangeRate, @NotNull BigDecimal amount,
                          @Size(max = 60) String reference, @NotNull @Size(max = 200) List<@Valid AllocationRequest> allocations, Long paymentMethodId) {
    }

    record PaymentRow(Long id, String number, LocalDate date, String party, String currencyCode, BigDecimal amount,
                      String reference, String status) {
    }

    record Details(String title, List<List<String>> fields, List<String> headings, List<List<String>> rows) {
    }

    record Open(Long documentId, String number, String type, LocalDate date, LocalDate dueDate, BigDecimal outstanding,
                boolean reduces) {
    }

    private final TradeService trade;
    private final PaymentService paymentService;
    private final TradeDocumentRepository documents;
    private final PaymentRepository payments;
    private final PartyRepository parties;
    private final org.springframework.jdbc.core.simple.JdbcClient jdbc;

    TradeController(TradeService trade, PaymentService paymentService, TradeDocumentRepository documents,
                    PaymentRepository payments, PartyRepository parties,
                    org.springframework.jdbc.core.simple.JdbcClient jdbc) {
        this.trade = trade;
        this.paymentService = paymentService;
        this.documents = documents;
        this.payments = payments;
        this.parties = parties;
        this.jdbc = jdbc;
    }

    @GetMapping("/trade/{slug}")
    PageResult<Row> list(@PathVariable String slug, @RequestParam Map<String, String> params) {
        Kind kind = Kind.slug(slug);
        kind.require("VIEW");
        Specification<TradeDocument> own = TradeController.<TradeDocument>scope("documentDate", params)
                .and((root, query, cb) -> cb.equal(root.get("documentType"), kind.documentType));
        var page = documents.findAll(DOCUMENTS.<TradeDocument>where(params).and(own), DOCUMENTS.page(params));
        Map<Long, String> names = names(page.map(TradeDocument::getPartyId).toList());
        Map<Long, String> fiscal = new HashMap<>();
        if (kind.sales && !page.isEmpty()) {
            jdbc.sql("select document_id, if(gateway_id is null, 'Refused', concat('No. ', coalesce(receipt_global_no, '?'))) "
                            + "from fiscal_receipt where tenant_id = :tenant and document_id in (:ids)")
                    .param("tenant", RequestContext.get().tenantId()).param("ids", page.map(TradeDocument::getId).toList())
                    .query(rs -> {
                        fiscal.put(rs.getLong(1), rs.getString(2));
                    });
        }
        return PageResult.of(page, d -> row(d, names.get(d.getPartyId()), fiscal.get(d.getId())));
    }

    @GetMapping("/trade/{slug}/{id}")
    @Transactional(readOnly = true)
    public Detail one(@PathVariable String slug, @PathVariable long id) {
        Kind kind = Kind.slug(slug);
        kind.require("VIEW");
        TradeDocument d = trade.find(kind, id);
        boolean open = d.getStatus().equals("DRAFT") || d.getStatus().equals("REJECTED");
        return new Detail(row(d, names(List.of(d.getPartyId())).get(d.getPartyId()), null), d.getExchangeRate(),
                d.isTaxInclusive(), d.getReference(), d.getNotes(), d.getNetTotal(), d.getTaxTotal(), d.getBaseTotal(),
                open && trade.rule(d).isPresent(), d.getJournalId(), d.getOriginalDocumentId(),
                d.getLines().stream().map(l -> lineView(l)).toList(), d.getWarehouseId(), partyCode(d.getPartyId()), originalNumber(d.getOriginalDocumentId()));
    }

    /** The codes another system knows a customer, a product and a tax by, so an integration can name them without a lookup. */
    private LineView lineView(com.telaccount.accounting.trade.domain.TradeLine l) {
        String productCode = l.getProductId() == null ? null : jdbc.sql("select code from product where id = ?").param(l.getProductId()).query(String.class).optional().orElse(null);
        var tax = l.getTaxCodeId() == null ? List.<Map<String, Object>>of() : jdbc.sql("select code, rate from tax_code where id = ?").param(l.getTaxCodeId()).query().listOfRows();
        return new LineView(l.getProductId(), l.getAccountId(), l.getDescription(), l.getQuantity(), l.getUnitPrice(), l.getDiscountPercent(), l.getTaxCodeId(), l.getNet(), l.getTax(),
                l.getCostCentreId(), productCode, tax.isEmpty() ? null : (String) tax.getFirst().get("code"), tax.isEmpty() ? null : (BigDecimal) tax.getFirst().get("rate"));
    }

    private String partyCode(Long partyId) {
        return partyId == null ? null : jdbc.sql("select code from party where id = ?").param(partyId).query(String.class).optional().orElse(null);
    }

    private String originalNumber(Long documentId) {
        return documentId == null ? null : jdbc.sql("select document_number from trade_document where id = ?").param(documentId).query(String.class).optional().orElse(null);
    }

    @PostMapping("/trade/{slug}")
    Map<String, Long> create(@PathVariable String slug, @Valid @RequestBody DocumentRequest r) {
        Kind kind = Kind.slug(slug);
        kind.require("CREATE");
        return Map.of("id", trade.create(kind, r.draft()).getId());
    }

    @PutMapping("/trade/{slug}/{id}")
    void update(@PathVariable String slug, @PathVariable long id, @Valid @RequestBody DocumentRequest r) {
        Kind kind = Kind.slug(slug);
        kind.require("EDIT");
        trade.update(kind, id, r.draft());
    }

    @DeleteMapping("/trade/{slug}/{id}")
    void delete(@PathVariable String slug, @PathVariable long id) {
        Kind kind = Kind.slug(slug);
        kind.require("DELETE");
        trade.delete(kind, id);
    }

    @PostMapping("/trade/{slug}/{id}/{action}")
    void act(@PathVariable String slug, @PathVariable long id, @PathVariable String action,
             @RequestBody(required = false) OnDate body) {
        Kind kind = Kind.slug(slug);
        switch (action) {
            case "submit" -> {
                kind.require("SUBMIT");
                trade.submit(kind, id);
            }
            case "withdraw" -> {
                kind.require("SUBMIT");
                trade.withdraw(kind, id);
            }
            case "post" -> {
                kind.require("POST");
                trade.post(kind, id);
            }
            case "cancel" -> {
                kind.require("REVERSE");
                trade.cancel(kind, id, body != null && body.date() != null ? body.date() : LocalDate.now());
            }
            default -> throw ApiException.notFound();
        }
    }

    // ---- receipts and payments

    @GetMapping("/payments/{slug}/{id}")
    @Transactional(readOnly = true)
    public Details paymentDetails(@PathVariable String slug, @PathVariable long id) {
        Payment p = paymentService.find(receipt(slug, "VIEW"), id);
        Long tenant = RequestContext.get().tenantId();
        List<List<String>> rows = jdbc.sql("select d.document_number, d.document_date, a.amount from payment_allocation a "
                        + "join trade_document d on d.id = a.document_id where a.payment_id = ? and a.tenant_id = ?")
                .params(id, tenant)
                .query((rs, i) -> List.of(rs.getString(1), rs.getString(2), rs.getBigDecimal(3).setScale(2, java.math.RoundingMode.HALF_UP).toPlainString())).list();
        String bank = jdbc.sql("select concat(code, ' ', name) from account where id = ? and tenant_id = ?")
                .params(p.getBankAccountId(), tenant).query(String.class).single();
        return new Details(p.getPaymentNumber(), List.of(
                List.of("Date", p.getPaymentDate().toString()), List.of("Name", names(List.of(p.getPartyId())).get(p.getPartyId())),
                List.of("Bank or cash account", bank), List.of("Amount", p.getAmount().setScale(2, java.math.RoundingMode.HALF_UP) + " " + p.getCurrencyCode()),
                List.of("Method", jdbc.sql("select payment_method from payment where id = ? and tenant_id = ?").params(id, tenant)
                        .query((rs, i) -> Objects.toString(rs.getString(1), "")).single()),
                List.of("Reference", Objects.toString(p.getReference(), "")), List.of("Status", p.getStatus()),
                List.of("Recorded by", Objects.toString(p.getCreatedBy(), ""))),
                List.of("Document", "Date", "Amount"), rows);
    }

    @GetMapping("/payments/{slug}")
    PageResult<PaymentRow> payments(@PathVariable String slug, @RequestParam Map<String, String> params) {
        boolean receipt = receipt(slug, "VIEW");
        Specification<Payment> own = TradeController.<Payment>scope("paymentDate", params)
                .and((root, query, cb) -> cb.equal(root.get("kind"), receipt ? "RECEIPT" : "PAYMENT"));
        var page = payments.findAll(PAYMENTS.<Payment>where(params).and(own), PAYMENTS.page(params));
        Map<Long, String> names = names(page.map(Payment::getPartyId).toList());
        return PageResult.of(page, p -> new PaymentRow(p.getId(), p.getPaymentNumber(), p.getPaymentDate(),
                names.get(p.getPartyId()), p.getCurrencyCode(), p.getAmount(), p.getReference(), p.getStatus()));
    }

    /** What a customer or supplier still has open, for allocating. */
    @GetMapping("/payments/{slug}/open")
    List<Open> open(@PathVariable String slug, @RequestParam long partyId, @RequestParam String currency) {
        boolean receipt = receipt(slug, "CREATE");
        Long company = RequestContext.get().companyId();
        return documents.findAll((root, query, cb) -> cb.and(cb.equal(root.get("companyId"), company),
                        cb.equal(root.get("partyId"), partyId), cb.equal(root.get("currencyCode"), currency),
                        cb.equal(root.get("status"), "POSTED"))).stream()
                .filter(d -> Kind.type(d.getDocumentType()).sales == receipt && d.getTotal().compareTo(d.getSettled()) > 0)
                .sorted(Comparator.comparing(TradeDocument::getDueDate))
                .map(d -> new Open(d.getId(), d.getDocumentNumber(), d.getDocumentType(), d.getDocumentDate(),
                        d.getDueDate(), d.getTotal().subtract(d.getSettled()), Kind.type(d.getDocumentType()).reducesBalance()))
                .toList();
    }

    @PostMapping("/payments/{slug}")
    Map<String, Object> pay(@PathVariable String slug, @Valid @RequestBody PaymentRequest r) {
        boolean receipt = receipt(slug, "CREATE");
        String method = r.paymentMethodId() == null ? null
                : jdbc.sql("select name from payment_method where id = ? and company_id = ? and tenant_id = ? and active")
                        .params(r.paymentMethodId(), RequestContext.get().companyId(), RequestContext.get().tenantId())
                        .query(String.class).optional().orElseThrow(() -> ApiException.bad("Unknown payment method"));
        Payment p = paymentService.record(receipt, new PaymentService.Request(r.partyId(), r.bankAccountId(),
                r.paymentDate(), r.currencyCode(), r.exchangeRate(), r.amount(), r.reference(),
                r.allocations().stream().map(a -> new PaymentService.Allocation(a.documentId(), a.amount())).toList()));
        if (method != null) {
            jdbc.sql("update payment set payment_method = ? where id = ? and tenant_id = ?")
                    .params(method, p.getId(), RequestContext.get().tenantId()).update();
        }
        return Map.of("id", p.getId(), "number", p.getPaymentNumber());
    }

    @PostMapping("/payments/{slug}/{id}/cancel")
    void cancelPayment(@PathVariable String slug, @PathVariable long id, @Valid @RequestBody OnDate body) {
        paymentService.cancel(receipt(slug, "REVERSE"), id, body.date());
    }

    private static boolean receipt(String slug, String action) {
        if (!slug.equals("receipts") && !slug.equals("payments")) {
            throw ApiException.notFound();
        }
        boolean receipt = slug.equals("receipts");
        if (!RequestContext.get().permissions().contains((receipt ? "AR.RECEIPT." : "AP.PAYMENT.") + action)) {
            throw ApiException.forbidden("You do not have permission for this action");
        }
        return receipt;
    }

    /** The selected company and branch, plus an optional range on the document's own date. */
    private static <T> Specification<T> scope(String dateField, Map<String, String> params) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null && !c.companyWide()) {
            throw ApiException.forbidden("Select a branch");
        }
        return (root, query, cb) -> {
            var where = cb.equal(root.get("companyId"), c.companyId());
            if (c.branchId() != null) {
                where = cb.and(where, cb.equal(root.get("branchId"), c.branchId()));
            }
            String from = params.getOrDefault("dateFrom", ""), to = params.getOrDefault("dateTo", "");
            if (!from.isBlank()) {
                where = cb.and(where, cb.greaterThanOrEqualTo(root.get(dateField), LocalDate.parse(from)));
            }
            if (!to.isBlank()) {
                where = cb.and(where, cb.lessThanOrEqualTo(root.get(dateField), LocalDate.parse(to)));
            }
            return where;
        };
    }

    private Map<Long, String> names(List<Long> ids) {
        return parties.findAllById(ids).stream().collect(Collectors.toMap(Party::getId, Party::getName));
    }

    private static Row row(TradeDocument d, String party, String fiscal) {
        return new Row(d.getId(), d.getDocumentNumber(), d.getDocumentDate(), d.getDueDate(), d.getPartyId(), party,
                d.getCurrencyCode(), d.getTotal(),
                d.getStatus().equals("POSTED") ? d.getTotal().subtract(d.getSettled()) : BigDecimal.ZERO, d.getStatus(), fiscal);
    }
}
