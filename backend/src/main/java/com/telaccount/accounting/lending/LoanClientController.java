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
import java.util.stream.Stream;

/** Borrowers: who they are (KYC), who stands behind them and what secures their loans. Kept apart from trade customers. */
@RestController
@RequestMapping("/api/lending/clients")
@Transactional
class LoanClientController {
    private static final int MAX_FILE = 5 * 1024 * 1024;

    record ClientRequest(@Size(max = 150) String fullName, @Size(max = 80) String firstName, @Size(max = 80) String middleName, @Size(max = 80) String lastName, @Size(max = 80) String nickname,
                         @Size(max = 30) String phone, @Email @Size(max = 190) String email,
                         @Size(max = 250) String address, @Size(max = 80) String city, @Size(max = 80) String country,
                         @Size(max = 40) String nationalId, @Past LocalDate dateOfBirth, @Size(max = 150) String employer,
                         @PositiveOrZero BigDecimal monthlyIncome, @Size(max = 200) String nextOfKin) {
    }

    /** What is sent in: first name and surname (a full name alone is split, for older screens and imports). */
    record GuarantorRequest(@Size(max = 80) String firstName, @Size(max = 80) String surname, @Size(max = 150) String fullName, @Size(max = 40) String nationalId, @Size(max = 30) String phone,
                            @Size(max = 250) String address, @Size(max = 60) String relationship) {
    }

    record Guarantor(Long id, String firstName, String surname, String fullName, String nationalId, String phone, String address, String relationship, boolean verified,
                     String verifiedBy, String verifiedOn, String verifyMethod, String verifyNote) {
    }

    /** The details read back by the person doing the check: they must match what is on file. */
    record Verify(@NotBlank @Size(max = 60) String method, @Size(max = 250) String note, @NotBlank @Size(max = 80) String firstName, @NotBlank @Size(max = 80) String surname,
                  @NotBlank @Size(max = 250) String address, @NotBlank @Size(max = 30) String phone) {
    }

    record KinRequest(@NotBlank @Size(max = 80) String firstName, @NotBlank @Size(max = 80) String surname, @Size(max = 250) String address, @Size(max = 30) String phone,
                      @Size(max = 40) String nationalId, @Size(max = 60) String relationship) {
    }

    record Kin(Long id, String firstName, String surname, String address, String phone, String nationalId, String relationship) {
    }

    record CollateralRequest(Long id, @NotBlank @Size(max = 60) String collateralType, @NotBlank @Size(max = 250) String description,
                             @Size(max = 80) String reference, @NotNull @Positive BigDecimal value, @NotBlank @Size(max = 3) String currencyCode,
                             @PositiveOrZero @Max(100) BigDecimal discountPct, @Size(max = 150) String ownerName, @Size(max = 200) String conditionNote) {
    }

    record Document(long id, String documentType, String fileName, int sizeBytes, String uploadedBy) {
    }

    record Client(long id, long branchId, String code, String fullName, String firstName, String middleName, String lastName, String nickname, String phone, String email, String address, String city,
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
                "guarantors", jdbc.sql("""
                                select id, first_name, surname, concat_ws(' ', first_name, surname) full_name, national_id, phone, address, relationship, verified, verified_by,
                                  cast(verified_on as char) verified_on, verify_method, verify_note from loan_guarantor where client_id = ? order by id""")
                        .param(id).query(Guarantor.class).list(),
                "nextOfKin", jdbc.sql("select id, first_name, surname, address, phone, national_id, relationship from loan_next_of_kin where client_id = ? order by id").param(id).query(Kin.class).list(),
                "collateral", jdbc.sql("""
                                select id, collateral_type collateralType, description, reference, value, currency_code currencyCode, discount_pct discountPct, round(value * (1 - discount_pct / 100), 2) recoverable,
                                  owner_name ownerName, condition_note conditionNote, cast(valued_on as char) valuedOn, valued_by valuedBy from loan_collateral where client_id = ? order by id""").param(id).query().listOfRows(),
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
        String[] n = names(r);
        String code = numbering.next(numbering.sequence(c.companyId(), branch, "LOAN_CLIENT"), branch, LocalDate.now());
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into loan_client (tenant_id, company_id, branch_id, code, full_name, status, created_by, created_at)
                        values (?, ?, ?, ?, ?, 'PENDING', ?, utc_timestamp(6))""")
                .params(c.tenantId(), c.companyId(), branch, code, n[4], c.actor()).update(key);
        long id = key.getKey().longValue();
        save(id, r);
        logs.audit("CREATE", "LoanClient", id, null, Map.of("code", code, "name", n[4]));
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
        String full = names(r)[4];
        save(id, r);
        // Changing who the person is sends an approved client back for checking.
        if (before.status().equals("APPROVED")
                && (!before.fullName().equals(full) || !Objects.equals(before.nationalId(), r.nationalId()))) {
            jdbc.sql("update loan_client set status = 'PENDING', status_note = 'Identity changed' where id = ?").param(id).update();
        }
        logs.audit("UPDATE", "LoanClient", id, null, Map.of("name", full));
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
    public void addGuarantor(@PathVariable long id, @Valid @RequestBody GuarantorRequest g) {
        find(id);
        String[] n = person(g.firstName(), g.surname(), g.fullName());
        jdbc.sql("insert into loan_guarantor (client_id, first_name, surname, full_name, national_id, phone, address, relationship) values (?, ?, ?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(id, n[0], n[1], n[2], g.nationalId(), g.phone(), g.address(), g.relationship())).update();
        logs.audit("CREATE", "LoanGuarantor", id, null, g);
    }

    /** Changing who a guarantor is, or how to reach them, means they have to be checked again. */
    @PutMapping("/{id}/guarantors/{guarantorId}")
    @PreAuthorize("hasAuthority('LON.CLIENT.EDIT')")
    public void editGuarantor(@PathVariable long id, @PathVariable long guarantorId, @Valid @RequestBody GuarantorRequest g) {
        find(id);
        String[] n = person(g.firstName(), g.surname(), g.fullName());
        if (jdbc.sql("""
                        update loan_guarantor set verified = if(first_name <=> ? and surname <=> ? and phone <=> ? and address <=> ?, verified, false),
                          first_name = ?, surname = ?, full_name = ?, national_id = ?, phone = ?, address = ?, relationship = ?
                        where id = ? and client_id = ?""")
                .params(Arrays.asList(n[0], n[1], g.phone(), g.address(), n[0], n[1], n[2], g.nationalId(), g.phone(), g.address(), g.relationship(), guarantorId, id)).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "LoanGuarantor", guarantorId, null, g);
    }

    /**
     * Checking a guarantor: the officer rings or visits them and reads back their first name, surname, address and phone. They must match what is on
     * file, and all four must be on file, or the guarantor stays unchecked.
     */
    @PostMapping("/{id}/guarantors/{guarantorId}/verify")
    @PreAuthorize("hasAuthority('LON.CLIENT.EDIT')")
    public void verifyGuarantor(@PathVariable long id, @PathVariable long guarantorId, @Valid @RequestBody Verify v) {
        find(id);
        Map<String, Object> g = jdbc.sql("select first_name, surname, address, phone from loan_guarantor where id = ? and client_id = ?").params(guarantorId, id).query().listOfRows().stream().findFirst()
                .orElseThrow(ApiException::notFound);
        List<String> missing = new ArrayList<>(), differs = new ArrayList<>();
        String[][] pairs = {{"first name", (String) g.get("first_name"), v.firstName()}, {"surname", (String) g.get("surname"), v.surname()}, {"address", (String) g.get("address"), v.address()},
                {"phone", (String) g.get("phone"), v.phone()}};
        for (String[] p : pairs) {
            if (p[1] == null || p[1].isBlank()) {
                missing.add(p[0]);
            } else if (!same(p[0], p[1], p[2])) {
                differs.add(p[0]);
            }
        }
        if (!missing.isEmpty()) {
            throw ApiException.bad("The guarantor's " + String.join(", ", missing) + " is not on file. Add it before checking them");
        }
        if (!differs.isEmpty()) {
            throw ApiException.bad("These do not match what is on file: " + String.join(", ", differs) + ". Correct the guarantor's details, or check again");
        }
        jdbc.sql("update loan_guarantor set verified = true, verified_by = ?, verified_on = curdate(), verify_method = ?, verify_note = ? where id = ?")
                .params(RequestContext.get().actor(), v.method().trim(), v.note() == null || v.note().isBlank() ? null : v.note().trim(), guarantorId).update();
        logs.audit("VERIFY", "LoanGuarantor", guarantorId, null, Map.of("method", v.method()));
    }

    @PostMapping("/{id}/next-of-kin")
    @PreAuthorize("hasAuthority('LON.CLIENT.EDIT')")
    public void addKin(@PathVariable long id, @Valid @RequestBody KinRequest k) {
        find(id);
        jdbc.sql("insert into loan_next_of_kin (client_id, first_name, surname, address, phone, national_id, relationship) values (?, ?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(id, k.firstName().trim(), k.surname().trim(), k.address(), k.phone(), k.nationalId(), k.relationship())).update();
        logs.audit("CREATE", "LoanNextOfKin", id, null, k);
    }

    @PutMapping("/{id}/next-of-kin/{kinId}")
    @PreAuthorize("hasAuthority('LON.CLIENT.EDIT')")
    public void editKin(@PathVariable long id, @PathVariable long kinId, @Valid @RequestBody KinRequest k) {
        find(id);
        if (jdbc.sql("update loan_next_of_kin set first_name = ?, surname = ?, address = ?, phone = ?, national_id = ?, relationship = ? where id = ? and client_id = ?")
                .params(Arrays.asList(k.firstName().trim(), k.surname().trim(), k.address(), k.phone(), k.nationalId(), k.relationship(), kinId, id)).update() == 0) {
            throw ApiException.notFound();
        }
    }

    @PostMapping("/{id}/collateral")
    @PreAuthorize("hasAuthority('LON.CLIENT.EDIT')")
    public void addCollateral(@PathVariable long id, @Valid @RequestBody CollateralRequest x) {
        find(id);
        RequestContext c = RequestContext.get();
        LoanCreditController.seedTypes(jdbc);
        // The discount is what the lender takes off the market value to allow for a forced sale. If none is given, the usual one for that kind of asset is used.
        BigDecimal discount = x.discountPct() != null ? x.discountPct() : jdbc.sql("select discount_pct from loan_collateral_type where company_id = ? and tenant_id = ? and name = ?")
                .params(c.companyId(), c.tenantId(), x.collateralType()).query(BigDecimal.class).optional().orElse(BigDecimal.ZERO);
        jdbc.sql("""
                        insert into loan_collateral (client_id, collateral_type, description, reference, value, currency_code, discount_pct, owner_name, condition_note, valued_on, valued_by)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, curdate(), ?)""")
                .params(Arrays.asList(id, x.collateralType(), x.description(), x.reference(), x.value(), x.currencyCode(), discount, x.ownerName(), x.conditionNote(), c.actor())).update();
        logs.audit("CREATE", "LoanCollateral", id, null, x);
    }

    @PutMapping("/{id}/collateral/{collateralId}")
    @PreAuthorize("hasAuthority('LON.CLIENT.EDIT')")
    public void editCollateral(@PathVariable long id, @PathVariable long collateralId, @Valid @RequestBody CollateralRequest x) {
        find(id);
        BigDecimal discount = x.discountPct() == null ? BigDecimal.ZERO : x.discountPct();
        if (jdbc.sql("""
                        update loan_collateral set collateral_type = ?, description = ?, reference = ?, value = ?, currency_code = ?, discount_pct = ?, owner_name = ?, condition_note = ?, valued_on = curdate(), valued_by = ?
                        where id = ? and client_id = ?""")
                .params(Arrays.asList(x.collateralType(), x.description(), x.reference(), x.value(), x.currencyCode(), discount, x.ownerName(), x.conditionNote(), RequestContext.get().actor(), collateralId, id)).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "LoanCollateral", collateralId, null, x);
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

    @DeleteMapping("/{id}/{part:guarantors|collateral|documents|next-of-kin}/{partId}")
    @PreAuthorize("hasAuthority('LON.CLIENT.EDIT')")
    public void remove(@PathVariable long id, @PathVariable String part, @PathVariable long partId) {
        find(id);
        String table = Map.of("guarantors", "loan_guarantor", "collateral", "loan_collateral", "documents", "loan_document", "next-of-kin", "loan_next_of_kin").get(part);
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

    /** First name, middle name, last name and nickname, and the full name made from them. A full name alone (an older import) is split into first and last. */
    private static String[] names(ClientRequest r) {
        String first = blank(r.firstName()), last = blank(r.lastName());
        if (first == null && last == null) {
            String[] parts = (r.fullName() == null ? "" : r.fullName().trim()).split("\\s+", 2);
            first = blank(parts[0]);
            last = parts.length > 1 ? blank(parts[1]) : null;
        }
        if (first == null) {
            throw ApiException.bad("Give the client's first name");
        }
        String middle = blank(r.middleName());
        String full = String.join(" ", Stream.of(first, middle, last).filter(Objects::nonNull).toList());
        return new String[] {first, middle, last, blank(r.nickname()), full.length() > 150 ? full.substring(0, 150) : full};
    }

    /** A person's first name and surname, from the two given or from a full name. */
    private static String[] person(String first, String surname, String full) {
        String f = blank(first), s = blank(surname);
        if (f == null && s == null) {
            String[] parts = (full == null ? "" : full.trim()).split("\\s+", 2);
            f = blank(parts[0]);
            s = parts.length > 1 ? blank(parts[1]) : null;
        }
        if (f == null || s == null) {
            throw ApiException.bad("Give the first name and the surname");
        }
        return new String[] {f, s, f + " " + s};
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    /** Phones are compared by their last nine digits, so 0772 111 222 and +263 772 111 222 are the same; other text ignoring case, spaces and punctuation. */
    private static boolean same(String what, String onFile, String given) {
        if (what.equals("phone")) {
            String a = onFile.replaceAll("\\D", ""), b = given.replaceAll("\\D", "");
            return a.length() >= 7 && b.length() >= 7 && a.substring(Math.max(0, a.length() - 9)).equals(b.substring(Math.max(0, b.length() - 9)));
        }
        String a = onFile.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", ""), b = given.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
        return !a.isEmpty() && a.equals(b);
    }

    private void save(long id, ClientRequest r) {
        String[] n = names(r);
        jdbc.sql("""
                        update loan_client set full_name = ?, first_name = ?, middle_name = ?, last_name = ?, nickname = ?, phone = ?, email = ?, address = ?, city = ?, country = ?, national_id = ?,
                          date_of_birth = ?, employer = ?, monthly_income = ?, next_of_kin = ? where id = ?""")
                .params(Arrays.asList(n[4], n[0], n[1], n[2], n[3], r.phone(), r.email(), r.address(), r.city(), r.country(), r.nationalId(),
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
                        select id, branch_id, code, full_name, first_name, middle_name, last_name, nickname, phone, email, address, city, country, national_id,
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
