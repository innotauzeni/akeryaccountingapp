package com.telaccount.accounting.lending;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.ContentDisposition;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.*;

/** Borrowers: who they are (KYC), who stands behind them and what secures their loans. Kept apart from trade customers. */
@RestController
@RequestMapping("/api/lending/clients")
@Transactional
class LoanClientController {
    private static final int MAX_FILE = 5 * 1024 * 1024;

    record ClientRequest(@NotBlank @Size(max = 150) String fullName, @Size(max = 30) String phone, @Email @Size(max = 190) String email,
                         @Size(max = 250) String address, @Size(max = 80) String city, @Size(max = 80) String country,
                         @Size(max = 40) String nationalId, @Past LocalDate dateOfBirth, @Size(max = 150) String employer,
                         @PositiveOrZero BigDecimal monthlyIncome, @Size(max = 200) String nextOfKin) {
    }

    record Guarantor(Long id, @NotBlank @Size(max = 150) String fullName, @Size(max = 40) String nationalId, @Size(max = 30) String phone,
                     @Size(max = 250) String address, @Size(max = 60) String relationship) {
    }

    record Collateral(Long id, @NotBlank @Size(max = 60) String collateralType, @NotBlank @Size(max = 250) String description,
                      @Size(max = 80) String reference, @NotNull @Positive BigDecimal value, @NotBlank @Size(max = 3) String currencyCode) {
    }

    record Document(long id, String documentType, String fileName, int sizeBytes, String uploadedBy) {
    }

    record Client(long id, long branchId, String code, String fullName, String phone, String email, String address, String city,
                  String country, String nationalId, String dateOfBirth, String employer, BigDecimal monthlyIncome,
                  String nextOfKin, String status, String statusNote) {
    }

    record Decision(@NotBlank @Pattern(regexp = "APPROVED|REJECTED|BLOCKED|PENDING") String status, @Size(max = 250) String note) {
    }

    private final JdbcClient jdbc;
    private final NumberingService numbering;
    private final LogService logs;
    private final com.telaccount.accounting.storage.StorageService storage;

    LoanClientController(JdbcClient jdbc, NumberingService numbering, LogService logs, com.telaccount.accounting.storage.StorageService storage) {
        this.storage = storage;
        this.jdbc = jdbc;
        this.numbering = numbering;
        this.logs = logs;
    }

    @GetMapping
    @PreAuthorize("hasAnyAuthority('LON.CLIENT.VIEW','LON.APPLICATION.CREATE')")
    public PageResult<Client> list(@RequestParam Map<String, String> params) {
        String status = params.getOrDefault("f_status", "");
        List<Client> rows = clients(null).stream().filter(c -> status.isBlank() || c.status().equals(status)).toList();
        return Listing.inMemory(rows, params, c -> c.code() + " " + c.fullName() + " " + c.phone() + " " + c.email() + " " + c.nationalId());
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('LON.CLIENT.VIEW')")
    public Map<String, Object> one(@PathVariable long id) {
        Client client = find(id);
        return Map.of("client", client,
                "guarantors", jdbc.sql("select id, full_name, national_id, phone, address, relationship from loan_guarantor where client_id = ? order by id")
                        .param(id).query(Guarantor.class).list(),
                "collateral", jdbc.sql("select id, collateral_type, description, reference, value, currency_code from loan_collateral where client_id = ? order by id")
                        .param(id).query(Collateral.class).list(),
                "documents", jdbc.sql("select id, document_type, file_name, size_bytes, uploaded_by from loan_document where client_id = ? order by id")
                        .param(id).query(Document.class).list(),
                "loans", jdbc.sql("""
                                select id, number, currency_code currencyCode, amount, status from loan_application
                                where client_id = ? order by id desc""").param(id).query().listOfRows());
    }

    @PostMapping
    @PreAuthorize("hasAuthority('LON.CLIENT.CREATE')")
    public Map<String, Long> create(@Valid @RequestBody ClientRequest r) {
        RequestContext c = RequestContext.get();
        long branch = Lending.branch();
        unique(r.nationalId(), 0);
        String code = numbering.next(numbering.sequence(c.companyId(), branch, "LOAN_CLIENT"), branch, LocalDate.now());
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into loan_client (tenant_id, company_id, branch_id, code, full_name, status, created_by, created_at)
                        values (?, ?, ?, ?, ?, 'PENDING', ?, utc_timestamp(6))""")
                .params(c.tenantId(), c.companyId(), branch, code, r.fullName(), c.actor()).update(key);
        long id = key.getKey().longValue();
        save(id, r);
        logs.audit("CREATE", "LoanClient", id, null, Map.of("code", code, "name", r.fullName()));
        return Map.of("id", id);
    }

    /** Many clients at once, from a spreadsheet. They start as pending: documents, guarantors and approval are still done for each. All rows are saved, or none. */
    @PostMapping("/import")
    @PreAuthorize("hasAuthority('LON.CLIENT.CREATE')")
    public Map<String, Integer> importClients(@RequestBody @Valid @Size(min = 1, max = 2000) List<@Valid ClientRequest> rows) {
        int line = 1;
        for (ClientRequest r : rows) {
            line++;
            try {
                create(r);
            } catch (ApiException e) {
                throw ApiException.bad("Row " + line + ": " + e.getMessage());
            }
        }
        return Map.of("created", rows.size());
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('LON.CLIENT.EDIT')")
    public void update(@PathVariable long id, @Valid @RequestBody ClientRequest r) {
        Client before = find(id);
        unique(r.nationalId(), id);
        save(id, r);
        // Changing who the person is sends an approved client back for checking.
        if (before.status().equals("APPROVED")
                && (!before.fullName().equals(r.fullName()) || !Objects.equals(before.nationalId(), r.nationalId()))) {
            jdbc.sql("update loan_client set status = 'PENDING', status_note = 'Identity changed' where id = ?").param(id).update();
        }
        logs.audit("UPDATE", "LoanClient", id, null, Map.of("name", r.fullName()));
    }

    @PostMapping("/{id}/decision")
    @PreAuthorize("hasAuthority('LON.CLIENT.APPROVE')")
    public void decide(@PathVariable long id, @Valid @RequestBody Decision d) {
        Client client = find(id);
        if (d.status().equals("APPROVED") && (client.nationalId() == null || client.nationalId().isBlank())) {
            throw ApiException.bad("Record the national ID before approving this client");
        }
        jdbc.sql("update loan_client set status = ?, status_note = ? where id = ?").params(Arrays.asList(d.status(), d.note(), id)).update();
        logs.audit(d.status(), "LoanClient", id, null, d);
    }

    @PostMapping("/{id}/guarantors")
    @PreAuthorize("hasAuthority('LON.CLIENT.EDIT')")
    public void addGuarantor(@PathVariable long id, @Valid @RequestBody Guarantor g) {
        find(id);
        jdbc.sql("insert into loan_guarantor (client_id, full_name, national_id, phone, address, relationship) values (?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(id, g.fullName(), g.nationalId(), g.phone(), g.address(), g.relationship())).update();
        logs.audit("CREATE", "LoanGuarantor", id, null, g);
    }

    @PostMapping("/{id}/collateral")
    @PreAuthorize("hasAuthority('LON.CLIENT.EDIT')")
    public void addCollateral(@PathVariable long id, @Valid @RequestBody Collateral x) {
        find(id);
        jdbc.sql("insert into loan_collateral (client_id, collateral_type, description, reference, value, currency_code) values (?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(id, x.collateralType(), x.description(), x.reference(), x.value(), x.currencyCode())).update();
        logs.audit("CREATE", "LoanCollateral", id, null, x);
    }

    @PostMapping("/{id}/documents")
    @PreAuthorize("hasAuthority('LON.CLIENT.EDIT')")
    public void upload(@PathVariable long id, @RequestParam String documentType, @RequestParam MultipartFile file) throws IOException {
        find(id);
        byte[] content = file.getBytes();
        String type = sniff(content);
        if (type == null || content.length > MAX_FILE) {
            throw ApiException.bad("Upload a PDF, JPG or PNG file of up to 5 MB");
        }
        String name = Objects.toString(file.getOriginalFilename(), "document").replaceAll("[^A-Za-z0-9._ -]", "_");
        // The file goes into the company's folder in storage; the client's record keeps only a pointer to it.
        String stored = name.matches("(?i).*\\.(pdf|png|jpe?g)") ? name : name + (type.equals("application/pdf") ? ".pdf" : type.equals("image/png") ? ".png" : ".jpg");
        long fileId = storage.save(stored, content, "LOAN_DOCUMENT", "LOAN_CLIENT", id).id();
        jdbc.sql("""
                        insert into loan_document (client_id, document_type, file_name, content_type, size_bytes, file_id, uploaded_by, uploaded_at)
                        values (?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                .params(id, documentType.length() > 60 ? documentType.substring(0, 60) : documentType,
                        name.length() > 200 ? name.substring(name.length() - 200) : name, type, content.length, fileId,
                        RequestContext.get().actor())
                .update();
        logs.audit("CREATE", "LoanDocument", id, null, Map.of("type", documentType, "file", name));
    }

    @GetMapping("/{id}/documents/{documentId}")
    @PreAuthorize("hasAuthority('LON.CLIENT.VIEW')")
    public ResponseEntity<byte[]> download(@PathVariable long id, @PathVariable long documentId) {
        find(id);
        record File(String fileName, String contentType, byte[] content) {
        }
        record Row(String fileName, String contentType, byte[] content, Long fileId) {
        }
        Row row = jdbc.sql("select file_name, content_type, content, file_id from loan_document where id = ? and client_id = ?")
                .params(documentId, id)
                .query((rs, i) -> new Row(rs.getString(1), rs.getString(2), rs.getBytes(3), rs.getObject(4) == null ? null : rs.getLong(4))).optional().orElseThrow(ApiException::notFound);
        File f = new File(row.fileName(), row.contentType(), row.content());
        if (row.fileId() != null) {
            try (var in = storage.open(row.fileId()).content()) {
                f = new File(row.fileName(), row.contentType(), in.readAllBytes());
            } catch (java.io.IOException e) {
                throw ApiException.bad("The document could not be read from storage");
            }
        }
        logs.audit("VIEW", "LoanDocument", documentId, null, null);
        return ResponseEntity.ok()
                .header("Content-Type", f.contentType())
                .header("Content-Disposition", ContentDisposition.attachment().filename(f.fileName(), StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff")
                .body(f.content());
    }

    @DeleteMapping("/{id}/{part:guarantors|collateral|documents}/{partId}")
    @PreAuthorize("hasAuthority('LON.CLIENT.EDIT')")
    public void remove(@PathVariable long id, @PathVariable String part, @PathVariable long partId) {
        find(id);
        String table = Map.of("guarantors", "loan_guarantor", "collateral", "loan_collateral", "documents", "loan_document").get(part);
        if (part.equals("documents")) {
            jdbc.sql("select file_id from loan_document where id = ? and client_id = ?").params(partId, id).query(Long.class).list().stream()
                    .filter(java.util.Objects::nonNull).findFirst().ifPresent(storage::remove);
        }
        jdbc.sql("delete from " + table + " where id = ? and client_id = ?").params(partId, id).update();
        logs.audit("DELETE", table, partId, null, null);
    }

    /** The file's first bytes, not its name or what the browser claims. */
    private static String sniff(byte[] b) {
        if (b.length > 4 && b[0] == '%' && b[1] == 'P' && b[2] == 'D' && b[3] == 'F') {
            return "application/pdf";
        }
        if (b.length > 3 && (b[0] & 0xff) == 0xff && (b[1] & 0xff) == 0xd8) {
            return "image/jpeg";
        }
        if (b.length > 8 && (b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') {
            return "image/png";
        }
        return null;
    }

    private void save(long id, ClientRequest r) {
        jdbc.sql("""
                        update loan_client set full_name = ?, phone = ?, email = ?, address = ?, city = ?, country = ?, national_id = ?,
                          date_of_birth = ?, employer = ?, monthly_income = ?, next_of_kin = ? where id = ?""")
                .params(Arrays.asList(r.fullName(), r.phone(), r.email(), r.address(), r.city(), r.country(), r.nationalId(),
                        r.dateOfBirth(), r.employer(), r.monthlyIncome(), r.nextOfKin(), id))
                .update();
    }

    private void unique(String nationalId, long except) {
        RequestContext c = RequestContext.get();
        if (nationalId != null && !nationalId.isBlank()
                && jdbc.sql("select count(*) from loan_client where company_id = ? and tenant_id = ? and national_id = ? and id <> ?")
                .params(c.companyId(), c.tenantId(), nationalId, except).query(Long.class).single() > 0) {
            throw ApiException.bad("A client with that national ID already exists");
        }
    }

    private List<Client> clients(Long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select id, branch_id, code, full_name, phone, email, address, city, country, national_id,
                               cast(date_of_birth as char) date_of_birth, employer, monthly_income, next_of_kin, status, status_note
                        from loan_client where company_id = :company and tenant_id = :tenant
                          and (:branch is null or branch_id = :branch) and (:id is null or id = :id)
                        order by id desc limit 5000""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("id", id)
                .query(Client.class).list();
    }

    private Client find(long id) {
        return clients(id).stream().findFirst().orElseThrow(ApiException::notFound);
    }
}
