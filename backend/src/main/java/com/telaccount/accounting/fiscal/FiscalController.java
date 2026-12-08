package com.telaccount.accounting.fiscal;

import com.telaccount.accounting.identity.application.AccessGuard;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.TradeService;
import com.telaccount.accounting.trade.domain.TradeDocument;
import com.telaccount.accounting.trade.domain.TradeLine;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.*;

/** Fiscal devices per branch, and fiscalisation of posted invoices and credit notes through FiscalHub. */
@RestController
@RequestMapping("/api")
public class FiscalController {
    record DeviceRequest(@NotNull Long branchId, @NotBlank @Pattern(regexp = "[A-Za-z0-9-]{1,60}") String deviceId,
                         @Size(max = 200) String token, boolean autoFiscalise, boolean active, Boolean useOnPos) {
    }

    record DeviceView(Long id, Long branchId, String branch, String deviceId, String token, boolean autoFiscalise, boolean active, boolean useOnPos) {
    }

    record Receipt(String status, String gatewayId, Long receiptGlobalNo, Integer fiscalDayNo, String qrUrl, BigDecimal total,
                   String errorCode, String errorMessage) {
    }

    private record Item(String name, String hsCode, BigDecimal rate, Integer fiscalTaxId) {
    }

    private record Sale(FiscalDevice device, String externalRef, Map<String, Object> body) {
    }

    private final FiscalDeviceRepository devices;
    private final FiscalHubClient hub;
    private final TradeService trade;
    private final AccessGuard guard;
    private final JdbcClient jdbc;
    private final TransactionTemplate transaction;
    private final LogService logs;
    private final String secretKey;

    FiscalController(FiscalDeviceRepository devices, FiscalHubClient hub, TradeService trade, AccessGuard guard,
                     JdbcClient jdbc, TransactionTemplate transaction, LogService logs,
                     @Value("${app.secret-key}") String secretKey) {
        this.devices = devices;
        this.hub = hub;
        this.trade = trade;
        this.guard = guard;
        this.jdbc = jdbc;
        this.transaction = transaction;
        this.logs = logs;
        this.secretKey = secretKey;
    }

    // ---- devices

    @GetMapping("/fiscal-devices")
    @PreAuthorize("hasAuthority('SET.FISCAL.VIEW')")
    PageResult<DeviceView> list(@RequestParam Map<String, String> params) {
        Map<Long, String> branches = new HashMap<>();
        jdbc.sql("select id, name from branch where company_id = ? and tenant_id = ?")
                .params(company(), RequestContext.get().tenantId())
                .query(rs -> {
                    branches.put(rs.getLong(1), rs.getString(2));
                });
        // The token never leaves the server again; the screen only shows that one is stored.
        List<DeviceView> rows = devices.findAll().stream().filter(d -> d.getCompanyId().equals(company()))
                .map(d -> new DeviceView(d.getId(), d.getBranchId(), branches.get(d.getBranchId()), d.getDeviceId(),
                        null, d.isAutoFiscalise(), d.isActive(), d.isUseOnPos()))
                .toList();
        return Listing.inMemory(rows, params, r -> r.branch() + " " + r.deviceId());
    }

    @PostMapping("/fiscal-devices")
    @PreAuthorize("hasAuthority('SET.FISCAL.CREATE')")
    void create(@Valid @RequestBody DeviceRequest r) {
        if (r.token() == null || r.token().isBlank()) {
            throw ApiException.bad("Paste the FiscalHub token for this device");
        }
        FiscalDevice d = new FiscalDevice();
        d.setCompanyId(company());
        save(d, r);
    }

    @PutMapping("/fiscal-devices/{id}")
    @PreAuthorize("hasAuthority('SET.FISCAL.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody DeviceRequest r) {
        save(device(id), r);
    }

    /** Asks FiscalHub which device the stored token belongs to. */
    @PostMapping("/fiscal-devices/{id}/test")
    @PreAuthorize("hasAuthority('SET.FISCAL.EDIT')")
    Map<String, String> test(@PathVariable long id) {
        FiscalDevice d = device(id);
        FiscalHubClient.Answer a = hub.get(token(d), "/api/v1/devices");
        if (!a.ok()) {
            throw ApiException.bad("FiscalHub refused the token (" + a.status() + ")");
        }
        boolean found = false;
        for (JsonNode node : a.body().isArray() ? a.body() : a.body().path("items")) {
            found |= node.path("id").asText("").equalsIgnoreCase(d.getDeviceId());
        }
        if (!found) {
            throw ApiException.bad("The token works, but not for the device id entered here");
        }
        return Map.of("message", "Connected to FiscalHub");
    }

    private void save(FiscalDevice d, DeviceRequest r) {
        guard.requireCompanyWide();
        if (jdbc.sql("select count(*) from branch where id = ? and company_id = ? and tenant_id = ?")
                .params(r.branchId(), company(), RequestContext.get().tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("That branch is not part of the company");
        }
        d.setBranchId(r.branchId());
        d.setDeviceId(r.deviceId());
        if (r.token() != null && !r.token().isBlank()) {
            String salt = salt();
            d.setTokenCipher(salt + ":" + Encryptors.delux(key(), salt).encrypt(r.token().trim()));
        }
        d.setAutoFiscalise(r.autoFiscalise());
        d.setActive(r.active());
        if (r.useOnPos() != null) {
            d.setUseOnPos(r.useOnPos());
        }
        devices.save(d);
        logs.audit("SAVE", "FiscalDevice", d.getId(), null, Map.of("branchId", r.branchId(), "deviceId", r.deviceId()));
    }

    // ---- fiscalisation

    record Row(Long id, String number, LocalDate date, String type, String customer, String currency, BigDecimal total,
               String status, Long receiptNo, String error, String qrUrl) {
    }

    /** Every attempt to fiscalise in the selected company or branch, newest first. */
    @GetMapping("/fiscal-receipts")
    @PreAuthorize("hasAuthority('FIS.RECEIPT.VIEW')")
    PageResult<Row> receipts(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        String branch = c.branchId() == null ? (c.companyWide() ? "" : " and false") : " and d.branch_id = " + c.branchId().longValue();
        List<Row> rows = jdbc.sql("select d.id, d.document_number number, d.document_date date, "
                        + "case d.document_type when 'SALES_CREDIT' then 'Credit note' when 'SALES_DEBIT' then 'Debit note' else 'Invoice' end type, p.name customer, d.currency_code currency, "
                        + "d.total, f.status, f.receipt_global_no receipt_no, f.error_message error, f.qr_url "
                        + "from fiscal_receipt f join trade_document d on d.id = f.document_id join party p on p.id = d.party_id "
                        + "where f.tenant_id = ? and d.company_id = ?" + branch + " order by f.updated_at desc limit 2000")
                .params(c.tenantId(), company()).query(Row.class).list();
        return Listing.inMemory(rows, params, r -> r.number() + " " + r.customer() + " " + r.status());
    }

    @GetMapping("/fiscal/{slug}/{id}")
    Map<String, Object> status(@PathVariable String slug, @PathVariable long id) {
        Kind kind = salesKind(slug, "VIEW");
        TradeDocument d = trade.find(kind, id);
        Map<String, Object> result = new HashMap<>();
        result.put("configured", devices.findAll().stream().anyMatch(x -> x.getBranchId().equals(d.getBranchId()) && x.isActive()));
        result.put("receipt", receipt(id).map(r -> withQr(d, r)).orElse(null));
        result.put("deviceId", devices.findAll().stream().filter(x -> x.getBranchId().equals(d.getBranchId())).map(FiscalDevice::getDeviceId).findFirst().orElse(null));
        result.put("auto", devices.findAll().stream().anyMatch(x -> x.getBranchId().equals(d.getBranchId()) && x.isActive() && x.isAutoFiscalise()));
        return result;
    }

    /** Not transactional around the HTTP call, so a slow gateway never holds database locks. */
    @PostMapping("/fiscal/{slug}/{id}")
    Receipt fiscalise(@PathVariable String slug, @PathVariable long id) {
        return send(salesKind(slug, "FISCALISE"), id);
    }

    /** Whether counter sales in this branch are to be sent to ZIMRA: a device is set up, active and used at the till. */
    public boolean onPointOfSale(Long branchId) {
        return branchId != null && devices.findAll().stream()
                .anyMatch(d -> d.getBranchId().equals(branchId) && d.isActive() && d.isUseOnPos() && d.getTokenCipher() != null);
    }

    /** For the point of sale, which has its own permission to sell. */
    public Object fiscaliseSale(long invoiceId) {
        return send(Kind.INVOICE, invoiceId);
    }

    private Receipt send(Kind kind, long id) {
        Optional<Receipt> done = receipt(id).filter(r -> r.gatewayId() != null);
        if (done.isPresent()) {
            trade.find(kind, id);
            return done.get();
        }
        Sale sale = transaction.execute(tx -> build(kind, id));
        FiscalHubClient.Answer a = hub.post(token(sale.device()), "/api/v1/devices/" + sale.device().getDeviceId() + "/receipts", sale.body());
        JsonNode b = a.body();
        boolean accepted = a.status() == 201 || a.status() == 202 || a.status() == 200;
        Receipt r = accepted
                ? new Receipt(b.path("status").asText("Submitted"), text(b, "id"), number(b, "receiptGlobalNo"),
                        number(b, "fiscalDayNo") == null ? null : number(b, "fiscalDayNo").intValue(), text(b, "qrUrl"),
                        b.path("total").isNumber() ? b.path("total").decimalValue() : null, null, null)
                : new Receipt("Refused", null, null, null, null, null, b.path("errorCode").asText("HTTP " + a.status()),
                        cut(b.path("title").asText("FiscalHub refused the sale"), 500));
        store(id, sale.externalRef(), r);
        logs.audit("FISCALISE", kind.documentType, id, null, Map.of("status", r.status()));
        if (!accepted) {
            throw ApiException.bad("FiscalHub: " + r.errorMessage() + " (" + r.errorCode() + ")");
        }
        return withQr(trade.find(kind, id), r);
    }

    /** A queued sale can be answered before its QR code exists, so ask again for the fiscal result until there is one. */
    private Receipt withQr(TradeDocument d, Receipt r) {
        if (r.gatewayId() == null || r.qrUrl() != null || !r.gatewayId().matches("[A-Za-z0-9-]+")) {
            return r;
        }
        try {
            FiscalHubClient.Answer a = hub.get(token(deviceOf(d)), "/api/v1/receipts/" + r.gatewayId() + "/fiscal");
            String qrUrl = text(a.body(), "qrUrl");
            if (!a.ok() || qrUrl == null) {
                return r;
            }
            jdbc.sql("update fiscal_receipt set qr_url = ?, status = ?, receipt_global_no = coalesce(?, receipt_global_no), "
                            + "updated_at = utc_timestamp(6) where document_id = ? and tenant_id = ?")
                    .params(qrUrl, a.body().path("status").asText(r.status()), number(a.body(), "receiptGlobalNo"), d.getId(), d.getTenantId())
                    .update();
            return receipt(d.getId()).orElse(r);
        } catch (ApiException unreachable) {
            return r; // the screen still opens; the next look tries again
        }
    }

    @GetMapping("/fiscal/{slug}/{id}/pdf")
    ResponseEntity<byte[]> pdf(@PathVariable String slug, @PathVariable long id, @RequestParam(defaultValue = "a4") String format) {
        TradeDocument d = trade.find(salesKind(slug, "VIEW"), id);
        Receipt r = receipt(id).filter(x -> x.gatewayId() != null && x.gatewayId().matches("[A-Za-z0-9-]+"))
                .orElseThrow(() -> ApiException.bad("Not fiscalised yet"));
        byte[] file = hub.pdf(token(deviceOf(d)), "/api/v1/receipts/" + r.gatewayId() + "/pdf?format=" + (format.equals("receipt") ? "receipt" : "a4"));
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF).body(file);
    }

    private Sale build(Kind kind, long id) {
        TradeDocument d = trade.find(kind, id);
        if (!d.getStatus().equals("POSTED")) {
            throw ApiException.bad("Post the document before fiscalising it");
        }
        if (TradeService.OPENING.equals(d.getReference())) {
            throw ApiException.bad("An opening balance is not a sale and is not fiscalised");
        }
        FiscalDevice device = deviceOf(d);
        List<Map<String, Object>> lines = new ArrayList<>();
        for (TradeLine l : d.getLines()) {
            Item item = jdbc.sql("""
                            select ? name, (select hs_code from product where id = ? and tenant_id = ?) hs_code,
                              (select rate from tax_code where id = ? and tenant_id = ?) rate,
                              (select fiscal_tax_id from tax_code where id = ? and tenant_id = ?) fiscal_tax_id""")
                    .params(l.getDescription(), l.getProductId(), d.getTenantId(), l.getTaxCodeId(), d.getTenantId(),
                            l.getTaxCodeId(), d.getTenantId())
                    .query(Item.class).single();
            lines.add(line(item, cut(item.name(), 200), l.getQuantity(), l.getUnitPrice(), false));
            BigDecimal discount = l.getQuantity().multiply(l.getUnitPrice()).multiply(l.getDiscountPercent())
                    .divide(BigDecimal.valueOf(100), 2, java.math.RoundingMode.HALF_UP);
            if (discount.signum() > 0) {
                lines.add(line(item, cut("Discount " + item.name(), 200), BigDecimal.ONE, discount, true));
            }
        }
        String externalRef = "TA-" + d.getUuid();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("externalRef", externalRef);
        body.put("invoiceNo", cut(d.getDocumentNumber(), 50));
        body.put("receiptType", kind == Kind.CREDIT_NOTE ? "CreditNote" : kind == Kind.SALES_DEBIT ? "DebitNote" : "FiscalInvoice");
        body.put("currency", d.getCurrencyCode());
        body.put("linesTaxInclusive", d.isTaxInclusive());
        body.put("autoOpenDay", true);
        body.put("lines", lines);
        // A counter sale says how it was paid; other invoices are raised on account and paid later.
        List<Map<String, Object>> paid = jdbc.sql("""
                        select p.method, p.cash, p.amount from pos_sale_payment p join pos_sale s on s.id = p.sale_id
                        where s.invoice_id = ? and s.tenant_id = ? and not s.voided""")
                .params(d.getId(), d.getTenantId())
                .query((rs, i) -> Map.<String, Object>of("moneyType", moneyType(rs.getString(1), rs.getBoolean(2)), "amount", rs.getBigDecimal(3)))
                .list();
        body.put("payments", paid.isEmpty() ? List.of(Map.of("moneyType", "Credit", "amount", d.getTotal())) : paid);
        Map<String, Object> buyer = jdbc.sql("select name, tin, vat_number from party where id = ? and tenant_id = ?")
                .params(d.getPartyId(), d.getTenantId())
                .query((rs, i) -> {
                    Map<String, Object> map = new LinkedHashMap<>();
                    map.put("registerName", rs.getString("name"));
                    String tin = rs.getString("tin"), vat = rs.getString("vat_number");
                    if (tin != null && tin.matches("\\d{10}")) {
                        map.put("tin", tin);
                        if (vat != null && !vat.isBlank()) {
                            map.put("vatNumber", vat);
                        }
                    }
                    return map;
                }).single();
        if (buyer.containsKey("tin")) {
            body.put("buyer", buyer);
        }
        if (kind != Kind.INVOICE) {
            String original = d.getOriginalDocumentId() == null ? null
                    : receipt(d.getOriginalDocumentId()).map(Receipt::gatewayId).orElse(null);
            if (original == null) {
                throw ApiException.bad("Choose the original invoice on the note, and fiscalise that invoice first");
            }
            if (d.getNotes() == null || d.getNotes().isBlank()) {
                throw ApiException.bad("ZIMRA needs the reason: write it in the notes");
            }
            body.put("originalReceiptId", original);
        }
        if (d.getNotes() != null && !d.getNotes().isBlank()) {
            body.put("notes", d.getNotes());
        }
        return new Sale(device, externalRef, body);
    }

    private static Map<String, Object> line(Item item, String name, BigDecimal quantity, BigDecimal price, boolean discount) {
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("name", name);
        if (item.hsCode() != null) {
            line.put("hsCode", item.hsCode());
        }
        line.put("quantity", quantity.stripTrailingZeros());
        line.put("unitPrice", price.stripTrailingZeros());
        if (item.fiscalTaxId() != null) {
            line.put("taxId", item.fiscalTaxId());
        } else if (item.rate() != null) {
            line.put("taxPercent", item.rate().stripTrailingZeros());
        } else {
            line.put("isExempt", true);
        }
        if (discount) {
            line.put("isDiscount", true);
        }
        return line;
    }

    private Optional<Receipt> receipt(long documentId) {
        return jdbc.sql("""
                        select status, gateway_id, receipt_global_no, fiscal_day_no, qr_url, total, error_code, error_message
                        from fiscal_receipt where document_id = ? and tenant_id = ?""")
                .params(documentId, RequestContext.get().tenantId()).query(Receipt.class).optional();
    }

    private void store(long documentId, String externalRef, Receipt r) {
        jdbc.sql("""
                        replace into fiscal_receipt (document_id, tenant_id, external_ref, gateway_id, status, receipt_global_no,
                          fiscal_day_no, qr_url, total, error_code, error_message, updated_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, now(6))""")
                .params(Arrays.asList(documentId, RequestContext.get().tenantId(), externalRef, r.gatewayId(), r.status(),
                        r.receiptGlobalNo(), r.fiscalDayNo(), r.qrUrl(), r.total(), r.errorCode(), r.errorMessage()))
                .update();
    }

    private FiscalDevice deviceOf(TradeDocument d) {
        return devices.findAll().stream().filter(x -> x.getBranchId().equals(d.getBranchId()) && x.isActive()).findFirst()
                .orElseThrow(() -> ApiException.bad("No fiscal device is set up for this branch (Settings > Fiscal Devices)"));
    }

    private FiscalDevice device(long id) {
        return devices.findById(id).filter(d -> d.getCompanyId().equals(company())).orElseThrow(ApiException::notFound);
    }

    private String token(FiscalDevice d) {
        String[] parts = d.getTokenCipher().split(":", 2);
        return Encryptors.delux(key(), parts[0]).decrypt(parts[1]);
    }

    private String key() {
        if (secretKey.length() < 24) {
            throw ApiException.bad("The server has no APP_SECRET_KEY, so tokens cannot be stored");
        }
        return secretKey;
    }

    private static String salt() {
        byte[] bytes = new byte[8];
        new java.security.SecureRandom().nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }

    /** One of the payment types FiscalHub knows, judged from the name the company gave the method. */
    static String moneyType(String method, boolean cash) {
        String name = method.toLowerCase(Locale.ROOT);
        return cash || name.contains("cash") && !name.contains("ecocash") ? "Cash"
                : name.matches(".*(ecocash|onemoney|innbucks|omari|wallet|mobile).*") ? "MobileWallet"
                : name.matches(".*(card|swipe|visa|zimswitch|pos).*") ? "Card"
                : name.matches(".*(bank|transfer|rtgs|zipit).*") ? "BankTransfer" : "Other";
    }

    private static Kind salesKind(String slug, String action) {
        Kind kind = Kind.slug(slug);
        if (!kind.sales) {
            throw ApiException.notFound();
        }
        kind.require(action);
        return kind;
    }

    private static Long company() {
        return RequestContext.get().companyId();
    }

    private static String text(JsonNode node, String field) {
        return node.path(field).isMissingNode() || node.path(field).isNull() ? null : node.path(field).asText();
    }

    private static Long number(JsonNode node, String field) {
        return node.path(field).isNumber() ? node.path(field).asLong() : null;
    }

    private static String cut(String s, int max) {
        return s == null || s.length() <= max ? s : s.substring(0, max);
    }
}
