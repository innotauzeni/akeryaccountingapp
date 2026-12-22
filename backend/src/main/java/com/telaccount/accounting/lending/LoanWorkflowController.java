package com.telaccount.accounting.lending;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.sms.SmsService;
import com.telaccount.accounting.storage.StorageService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.ContentDisposition;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

/**
 * The road a loan travels: assessed on the ground by the loan officer (with photographs), sent to credit, reviewed by a credit officer,
 * approved, offer letter, signed, paid out, then followed. Also what each loan officer does with clients and what is still to do.
 */
@RestController
@RequestMapping("/api/lending")
@Transactional
class LoanWorkflowController {
    static final String STAGE = """
            case a.status
              when 'PENDING' then case when a.submitted_on is null then 'ASSESSMENT' when p.require_credit_review and coalesce(a.credit_status, '') <> 'RECOMMENDED' then 'CREDIT' else 'APPROVAL' end
              when 'SUBMITTED' then 'APPROVAL'
              when 'APPROVED' then case when g.status is null then 'OFFER' when g.status <> 'SIGNED' then 'SIGNATURE' else 'DISBURSEMENT' end
              when 'DISBURSED' then 'RUNNING'
              else a.status end""";
    static final List<String[]> STAGES = List.of(new String[] {"ASSESSMENT", "Pending assessment", "Assessment"}, new String[] {"CREDIT", "Pending credit review", "Credit review"},
            new String[] {"APPROVAL", "Pending approval", "Approval"}, new String[] {"OFFER", "Pending offer letter", "Offer letter"}, new String[] {"SIGNATURE", "Pending signature", "Signature"},
            new String[] {"DISBURSEMENT", "Pending disbursement", "Pay out"}, new String[] {"RUNNING", "Running", "Running"});
    private static final Map<String, List<String>> DEFAULT_LISTS = Map.of(
            "PHOTO", List.of("Business premises", "Stock", "Home", "Employees at work", "Paying bills (receipts)", "Collateral", "Other"),
            "DOC", List.of("National ID copy", "Proof of residence", "Proof of income (payslip or business records)", "Collateral ownership papers", "Guarantor's ID", "Business licence or permit", "Bank or mobile money statement"),
            "ACTIVITY", List.of("Phone call", "Field visit", "SMS or WhatsApp", "Office meeting", "Promise to pay", "Payment collected", "Note"));
    private static final Map<String, String> LIST_CODES = Map.of("PHOTO", "LON.PHOTOCAT", "DOC", "LON.DOCREQ", "ACTIVITY", "LON.ACTTYPE");

    record ListItem(@NotBlank @Size(max = 100) String name, @PositiveOrZero Integer sortOrder, Boolean active) {
    }

    record Note(@NotBlank @Size(max = 1000) String note) {
    }

    record DocItem(@NotNull Long itemId, boolean received, @Size(max = 300) String note) {
    }

    record Docs(@NotNull List<DocItem> items) {
    }

    record ActivityRequest(Long applicationId, Long clientId, @NotBlank @Size(max = 100) String kind, LocalDateTime occurredAt, @Size(max = 1000) String outcome, LocalDate promiseDate,
                           @PositiveOrZero BigDecimal promiseAmount, LocalDate followUpOn) {
    }

    record TaskRequest(Long applicationId, Long clientId, @NotBlank @Size(max = 250) String title, @NotNull LocalDate dueOn, Long officerId) {
    }

    record Done(@Size(max = 500) String note) {
    }

    private final JdbcClient jdbc;
    private final LoanAccountController accounts;
    private final LoanCreditController credit;
    private final LogService logs;
    private final StorageService storage;
    private final SmsService sms;
    private final LoanBureauController bureaus;

    LoanWorkflowController(JdbcClient jdbc, LoanAccountController accounts, LoanCreditController credit, LogService logs, StorageService storage, SmsService sms, LoanBureauController bureaus) {
        this.bureaus = bureaus;
        this.jdbc = jdbc;
        this.accounts = accounts;
        this.credit = credit;
        this.logs = logs;
        this.storage = storage;
        this.sms = sms;
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    // ---- the lists each lender keeps: kinds of photo, documents credit looks for, kinds of activity

    private String kindOf(String path) {
        String kind = switch (path) {
            case "photo" -> "PHOTO";
            case "document" -> "DOC";
            case "activity" -> "ACTIVITY";
            default -> throw ApiException.notFound();
        };
        return kind;
    }

    private void need(String kind, String action) {
        if (!RequestContext.get().permissions().contains(LIST_CODES.get(kind) + "." + action) && !(action.equals("VIEW") && RequestContext.get().permissions().contains("LON.APPLICATION.VIEW"))) {
            throw ApiException.forbidden("You are not allowed to do that");
        }
    }

    static void seedList(JdbcClient jdbc, String kind) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from loan_list_item where company_id = ? and tenant_id = ? and kind = ?").params(c.companyId(), c.tenantId(), kind).query(Long.class).single() > 0) {
            return;
        }
        int order = 10;
        for (String name : DEFAULT_LISTS.get(kind)) {
            jdbc.sql("insert ignore into loan_list_item (tenant_id, company_id, kind, name, sort_order, active) values (?, ?, ?, ?, ?, true)").params(c.tenantId(), c.companyId(), kind, name, order).update();
            order += 10;
        }
    }

    @GetMapping("/lists/{what}")
    PageResult<Map<String, Object>> items(@PathVariable String what, @RequestParam Map<String, String> params) {
        String kind = kindOf(what);
        need(kind, "VIEW");
        RequestContext c = RequestContext.get();
        seedList(jdbc, kind);
        return Listing.inMemory(jdbc.sql("select id, name, sort_order sortOrder, active from loan_list_item where company_id = ? and tenant_id = ? and kind = ? order by sort_order, name")
                .params(c.companyId(), c.tenantId(), kind).query().listOfRows(), params, r -> String.valueOf(r.get("name")));
    }

    @GetMapping("/lists/{what}/options")
    List<Map<String, Object>> itemOptions(@PathVariable String what) {
        String kind = kindOf(what);
        need(kind, "VIEW");
        RequestContext c = RequestContext.get();
        seedList(jdbc, kind);
        return jdbc.sql("select id, name from loan_list_item where company_id = ? and tenant_id = ? and kind = ? and active order by sort_order, name").params(c.companyId(), c.tenantId(), kind).query().listOfRows();
    }

    @PostMapping("/lists/{what}")
    void addItem(@PathVariable String what, @Valid @RequestBody ListItem i) {
        String kind = kindOf(what);
        need(kind, "CREATE");
        RequestContext c = RequestContext.get();
        seedList(jdbc, kind);
        try {
            jdbc.sql("insert into loan_list_item (tenant_id, company_id, kind, name, sort_order, active) values (?, ?, ?, ?, ?, ?)")
                    .params(c.tenantId(), c.companyId(), kind, i.name().trim(), i.sortOrder() == null ? 500 : i.sortOrder(), !Boolean.FALSE.equals(i.active())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That is already in the list");
        }
    }

    @PutMapping("/lists/{what}/{id}")
    void editItem(@PathVariable String what, @PathVariable long id, @Valid @RequestBody ListItem i) {
        String kind = kindOf(what);
        need(kind, "EDIT");
        RequestContext c = RequestContext.get();
        try {
            if (jdbc.sql("update loan_list_item set name = ?, sort_order = coalesce(?, sort_order), active = ? where id = ? and company_id = ? and tenant_id = ? and kind = ?")
                    .params(i.name().trim(), i.sortOrder(), !Boolean.FALSE.equals(i.active()), id, c.companyId(), c.tenantId(), kind).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That is already in the list");
        }
    }

    // ---- where a loan stands, and the pipeline of a loan officer

    @GetMapping("/applications/{id}/journey")
    @PreAuthorize("hasAnyAuthority('LON.APPLICATION.VIEW','LON.DISBURSE.VIEW')")
    Map<String, Object> journey(@PathVariable long id) {
        accounts.find(id);
        Map<String, Object> row = jdbc.sql("select " + STAGE + " stage, a.credit_status creditStatus, a.credit_note creditNote, a.submitted_on submittedOn, a.status status "
                + "from loan_application a join loan_product p on p.id = a.product_id left join loan_agreement g on g.application_id = a.id where a.id = ?").param(id).query().singleRow();
        String stage = String.valueOf(row.get("stage"));
        int at = -1;
        for (int i = 0; i < STAGES.size(); i++) {
            if (STAGES.get(i)[0].equals(stage)) {
                at = i;
            }
        }
        List<Map<String, Object>> steps = new ArrayList<>();
        for (int i = 0; i < STAGES.size(); i++) {
            steps.add(Map.of("key", STAGES.get(i)[0], "label", STAGES.get(i)[2], "state", at < 0 ? "todo" : i < at ? "done" : i == at ? "current" : "todo"));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("stage", stage);
        out.put("label", at < 0 ? stage : STAGES.get(at)[1]);
        out.put("steps", steps);
        out.put("returned", "RETURNED".equals(row.get("creditStatus")));
        out.put("creditNote", row.get("creditNote"));
        out.put("submittedOn", row.get("submittedOn") == null ? null : row.get("submittedOn").toString());
        return out;
    }

    @GetMapping("/pipeline")
    @PreAuthorize("hasAuthority('LON.PIPELINE.VIEW')")
    Map<String, Object> pipeline(@RequestParam(required = false) Long officerId, @RequestParam(defaultValue = "false") boolean mine) {
        RequestContext c = RequestContext.get();
        Long officer = mine ? c.userId() : officerId;
        List<Map<String, Object>> rows = jdbc.sql("select a.id, a.number, a.client_id clientId, k.full_name client, " + STAGE + " stage, "
                + """
                        coalesce(ap.business_type, a.purpose) project, concat_ws(', ', k.address, k.city) place, p.name loanType, a.amount amountApplied, a.currency_code currency, ap.recommended_amount recommended,
                        cast(coalesce(a.submitted_on, date(a.created_at)) as char) submitted, datediff(curdate(), coalesce(a.submitted_on, date(a.created_at))) days, a.still_interested stillInterested, ap.weighted_score score, ap.grade, u.full_name officer, a.officer_id officerId,
                        a.credit_status creditStatus, a.credit_note creditNote,
                        (select group_concat(distinct c.collateral_type separator ', ') from loan_pledge pl join loan_collateral c on c.id = pl.collateral_id where pl.application_id = a.id) security,
                        (select group_concat(concat(gu.first_name, ' ', gu.surname) separator ', ') from loan_guarantor gu where gu.client_id = a.client_id) guarantor
                        from loan_application a join loan_client k on k.id = a.client_id join loan_product p on p.id = a.product_id left join loan_agreement g on g.application_id = a.id
                        left join loan_appraisal ap on ap.application_id = a.id left join app_user u on u.id = a.officer_id
                        where a.company_id = :company and a.tenant_id = :tenant and (:branch is null or a.branch_id = :branch) and a.status in ('PENDING', 'SUBMITTED', 'APPROVED', 'DISBURSED')
                          and (:officer is null or a.officer_id = :officer) order by a.id desc limit 3000""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("officer", officer).query().listOfRows();
        List<Map<String, Object>> stages = new ArrayList<>();
        Map<String, Map<String, Object>> byKey = new LinkedHashMap<>();
        for (String[] s : STAGES) {
            Map<String, Object> st = new LinkedHashMap<>();
            st.put("key", s[0]);
            st.put("label", s[1]);
            st.put("rows", new ArrayList<Map<String, Object>>());
            st.put("count", 0);
            st.put("total", BigDecimal.ZERO);
            byKey.put(s[0], st);
            stages.add(st);
        }
        for (Map<String, Object> r : rows) {
            Map<String, Object> st = byKey.get(String.valueOf(r.get("stage")));
            if (st == null) {
                continue;
            }
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> list = (List<Map<String, Object>>) st.get("rows");
            if (!"RUNNING".equals(st.get("key")) || list.size() < 200) {
                list.add(r);
            }
            st.put("count", (int) st.get("count") + 1);
            st.put("total", ((BigDecimal) st.get("total")).add((BigDecimal) r.get("amountApplied")));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("stages", stages);
        out.put("weekBeginning", LocalDate.now().with(java.time.DayOfWeek.MONDAY).toString());
        out.put("officerId", officer);
        out.put("me", c.userId());
        return out;
    }

    @PutMapping("/applications/{id}/interested")
    @PreAuthorize("hasAuthority('LON.APPLICATION.EDIT')")
    void interested(@PathVariable long id, @RequestParam boolean value) {
        accounts.find(id);
        jdbc.sql("update loan_application set still_interested = ? where id = ?").params(value, id).update();
    }

    // ---- the loan officer sends the loan to credit

    @PostMapping("/applications/{id}/submit-to-credit")
    @PreAuthorize("hasAuthority('LON.APPLICATION.EDIT')")
    Map<String, Object> submitToCredit(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        LoanAccountController.Application a = accounts.lock(id);
        LoanAccountController.require(a, "PENDING");
        if (jdbc.sql("select submitted_on is not null and coalesce(credit_status, '') <> 'RETURNED' from loan_application where id = ?").param(id).query(Boolean.class).single()) {
            throw ApiException.bad("This loan has already been sent to credit");
        }
        List<String> bureauBlocks = bureaus.blocks(id);
        if (!bureauBlocks.isEmpty()) {
            throw ApiException.bad("Before sending to credit: " + String.join("; ", bureauBlocks));
        }
        boolean review = jdbc.sql("select require_credit_review from loan_product where id = ?").param(a.productId()).query(Boolean.class).optional().orElse(false);
        if (review) {
            Map<String, Object> ap = credit.appraisal(id);
            @SuppressWarnings("unchecked")
            Map<String, Object> score = (Map<String, Object>) ap.get("score");
            List<String> missing = new ArrayList<>();
            if (ap.get("appraisal") == null || score.get("score") == null) {
                missing.add("complete the 5 Cs appraisal (every criterion rated)");
            } else if ("DECLINE".equals(score.get("decision"))) {
                missing.add("the 5 Cs score of " + score.get("score") + "% is below what the lender considers");
            }
            if (jdbc.sql("select count(*) from loan_field_photo where application_id = ?").param(id).query(Long.class).single() == 0) {
                missing.add("add photographs from the field visit");
            }
            if (!missing.isEmpty()) {
                throw ApiException.bad("Before sending to credit: " + String.join("; ", missing));
            }
        }
        jdbc.sql("update loan_application set submitted_on = curdate(), submitted_by = ?, credit_status = null, credit_note = null where id = ?").params(c.actor(), id).update();
        logs.audit("SENT_TO_CREDIT", "LoanApplication", id, null, null);
        return journey(id);
    }

    // ---- photographs from the field visit

    @GetMapping("/applications/{id}/photos")
    @PreAuthorize("hasAnyAuthority('LON.APPLICATION.VIEW')")
    List<Map<String, Object>> photos(@PathVariable long id) {
        accounts.find(id);
        return jdbc.sql("select id, category, caption, taken_by takenBy, date_format(taken_at, '%Y-%m-%d %H:%i') takenAt from loan_field_photo where application_id = ? order by id").param(id).query().listOfRows();
    }

    @PostMapping("/applications/{id}/photos")
    @PreAuthorize("hasAuthority('LON.APPLICATION.EDIT')")
    Map<String, Object> addPhoto(@PathVariable long id, @RequestParam @NotBlank String category, @RequestParam(required = false) @Size(max = 200) String caption, @RequestParam MultipartFile file) throws IOException {
        RequestContext c = RequestContext.get();
        LoanAccountController.Application a = accounts.find(id);
        seedList(jdbc, "PHOTO");
        if (jdbc.sql("select count(*) from loan_list_item where company_id = ? and tenant_id = ? and kind = 'PHOTO' and name = ? and active").params(c.companyId(), c.tenantId(), category).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of the photo types");
        }
        byte[] content = file.getBytes();
        String type = content.length > 3 && (content[0] & 0xff) == 0xff && (content[1] & 0xff) == 0xd8 ? "jpg" : content.length > 8 && (content[0] & 0xff) == 0x89 && content[1] == 'P' ? "png" : null;
        if (type == null || content.length > 8 * 1024 * 1024) {
            throw ApiException.bad("Upload a JPG or PNG photograph of up to 8 MB");
        }
        long fileId = storage.save("field-" + a.number().replace('/', '-') + "-" + System.currentTimeMillis() + "." + type, content, "LOAN_DOCUMENT", "LOAN_PHOTO", id).id();
        jdbc.sql("insert into loan_field_photo (tenant_id, application_id, category, caption, file_id, taken_by, taken_at) values (?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(c.tenantId(), id, category, blank(caption), fileId, c.actor()).update();
        logs.audit("PHOTO_ADDED", "LoanApplication", id, null, Map.of("category", category));
        return Map.of("count", photos(id).size());
    }

    @GetMapping("/photos/{photoId}")
    @PreAuthorize("hasAuthority('LON.APPLICATION.VIEW')")
    ResponseEntity<byte[]> photo(@PathVariable long photoId) throws IOException {
        RequestContext c = RequestContext.get();
        Map<String, Object> row = jdbc.sql("select p.file_id, p.application_id from loan_field_photo p join loan_application a on a.id = p.application_id where p.id = ? and a.company_id = ? and a.tenant_id = ?")
                .params(photoId, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        var f = storage.open(((Number) row.get("file_id")).longValue());
        try (var in = f.content()) {
            byte[] bytes = in.readAllBytes();
            MediaType type = bytes.length > 1 && (bytes[0] & 0xff) == 0xff ? MediaType.IMAGE_JPEG : MediaType.IMAGE_PNG;
            return ResponseEntity.ok().contentType(type).header("Content-Disposition", ContentDisposition.inline().filename("photo-" + photoId, StandardCharsets.UTF_8).build().toString())
                    .header("X-Content-Type-Options", "nosniff").body(bytes);
        }
    }

    @DeleteMapping("/applications/{id}/photos/{photoId}")
    @PreAuthorize("hasAuthority('LON.APPLICATION.EDIT')")
    void deletePhoto(@PathVariable long id, @PathVariable long photoId) {
        LoanAccountController.Application a = accounts.find(id);
        LoanAccountController.require(a, "PENDING", "REJECTED");
        jdbc.sql("delete from loan_field_photo where id = ? and application_id = ?").params(photoId, id).update();
    }

    // ---- credit review

    @GetMapping("/applications/{id}/credit-review")
    @PreAuthorize("hasAnyAuthority('LON.CREDIT.VIEW','LON.APPLICATION.VIEW')")
    Map<String, Object> creditReview(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        LoanAccountController.Application a = accounts.find(id);
        seedList(jdbc, "DOC");
        Map<String, Object> out = new LinkedHashMap<>();
        Map<String, Object> state = new LinkedHashMap<>(jdbc.sql("select a.submitted_on submittedOn, a.submitted_by submittedBy, a.credit_status creditStatus, a.credit_by creditBy, a.credit_on creditOn, a.credit_note creditNote, k.status clientStatus "
                + "from loan_application a join loan_client k on k.id = a.client_id where a.id = ?").param(id).query().singleRow());
        state.replaceAll((k, v) -> v instanceof java.sql.Date d ? d.toString() : v);
        out.put("state", state);
        String schedulePaid = "s.principal + s.interest > s.principal_paid + s.interest_paid + s.interest_waived";
        List<Map<String, Object>> history = jdbc.sql("select a.id, a.number, a.status, a.amount, a.currency_code currency, cast(a.disbursed_date as char) disbursed, a.base_outstanding outstanding, "
                + "(select coalesce(sum(s.principal + s.interest - s.principal_paid - s.interest_paid - s.interest_waived), 0) from loan_schedule s where s.application_id = a.id and s.due_date < curdate() and " + schedulePaid + ") arrears, "
                + "(select coalesce(max(datediff(curdate(), s.due_date)), 0) from loan_schedule s where s.application_id = a.id and s.due_date < curdate() and " + schedulePaid + ") daysLate, "
                + "(select coalesce(sum(s.penalty_charged), 0) from loan_schedule s where s.application_id = a.id) penalties "
                + "from loan_application a where a.client_id = ? and a.id <> ? and a.status not in ('PENDING', 'SUBMITTED', 'APPROVED', 'REJECTED') order by a.id desc").params(a.clientId(), id).query().listOfRows();
        out.put("history", history);
        List<Map<String, Object>> others = jdbc.sql("select a.id, a.number, a.status, a.amount, a.currency_code currency from loan_application a where a.client_id = ? and a.id <> ? and a.status in ('PENDING', 'SUBMITTED', 'APPROVED') order by a.id")
                .params(a.clientId(), id).query().listOfRows();
        out.put("pending", others);
        List<Map<String, Object>> docs = jdbc.sql("""
                        select i.id itemId, i.name, i.active, coalesce(d.received, false) received, d.note from loan_list_item i left join loan_credit_doc d on d.item_id = i.id and d.application_id = ?
                        where i.company_id = ? and i.tenant_id = ? and i.kind = 'DOC' and (i.active or d.item_id is not null) order by i.sort_order, i.name""").params(id, c.companyId(), c.tenantId()).query().listOfRows();
        docs.forEach(d -> {
            d.put("received", d.get("received") instanceof Number n ? n.intValue() != 0 : Boolean.TRUE.equals(d.get("received")));
            d.put("active", d.get("active") instanceof Number n ? n.intValue() != 0 : !Boolean.FALSE.equals(d.get("active")));
        });
        out.put("documents", docs);
        Map<String, Object> ap = credit.appraisal(id);
        @SuppressWarnings("unchecked")
        Map<String, Object> score = (Map<String, Object>) ap.get("score");
        Map<String, Object> cover = credit.cover(id);
        out.put("score", score);
        @SuppressWarnings("unchecked")
        Map<String, Object> appraisal = (Map<String, Object>) ap.get("appraisal");
        Map<String, Object> recommended = new LinkedHashMap<>();
        recommended.put("amount", appraisal == null ? null : appraisal.get("recommendedAmount"));
        recommended.put("by", appraisal == null ? null : appraisal.get("recommendedBy"));
        out.put("recommended", recommended);
        out.put("cover", Map.of("verdict", cover.get("verdict"), "message", cover.get("message")));
        long photos = jdbc.sql("select count(*) from loan_field_photo where application_id = ?").param(id).query(Long.class).single();
        out.put("photos", photos);
        long unverified = jdbc.sql("select count(*) from loan_guarantor where client_id = ? and not verified").param(a.clientId()).query(Long.class).single();
        long guarantors = jdbc.sql("select count(*) from loan_guarantor where client_id = ?").param(a.clientId()).query(Long.class).single();
        List<Map<String, Object>> issues = new ArrayList<>();
        if (!"APPROVED".equals(state.get("clientStatus"))) {
            issues.add(Map.of("level", "BLOCK", "text", "The client is not approved (status " + state.get("clientStatus") + ")"));
        }
        if (appraisal == null || score.get("score") == null) {
            issues.add(Map.of("level", "BLOCK", "text", "The 5 Cs appraisal is not complete"));
        } else if ("DECLINE".equals(score.get("decision"))) {
            issues.add(Map.of("level", "BLOCK", "text", "The 5 Cs score is below what the lender considers"));
        }
        for (Map<String, Object> h : history) {
            if (((Number) h.get("daysLate")).intValue() > 0) {
                issues.add(Map.of("level", "BLOCK", "text", "Loan " + h.get("number") + " is " + h.get("daysLate") + " days late, " + ((BigDecimal) h.get("arrears")).setScale(2, RoundingMode.HALF_UP) + " in arrears"));
            } else if (((BigDecimal) h.get("penalties")).signum() > 0) {
                issues.add(Map.of("level", "WARN", "text", "Loan " + h.get("number") + " attracted late payment penalties of " + ((BigDecimal) h.get("penalties")).setScale(2, RoundingMode.HALF_UP)));
            }
        }
        if (!others.isEmpty()) {
            issues.add(Map.of("level", "WARN", "text", others.size() + " other application(s) by this client are still open"));
        }
        List<String> missingDocs = docs.stream().filter(d -> !Boolean.TRUE.equals(d.get("received")) && !Boolean.FALSE.equals(d.get("active")) && !(d.get("active") instanceof Number n && n.intValue() == 0)).map(d -> String.valueOf(d.get("name"))).toList();
        if (!missingDocs.isEmpty()) {
            issues.add(Map.of("level", "BLOCK", "text", "Documents are missing: " + String.join(", ", missingDocs)));
        }
        if ("SHORT".equals(cover.get("verdict")) || "NONE".equals(cover.get("verdict"))) {
            issues.add(Map.of("level", "WARN", "text", String.valueOf(cover.get("message"))));
        }
        if (guarantors == 0) {
            issues.add(Map.of("level", "WARN", "text", "No guarantor is on file"));
        } else if (unverified > 0) {
            issues.add(Map.of("level", "WARN", "text", unverified + " guarantor(s) have not been checked yet"));
        }
        if (photos == 0) {
            issues.add(Map.of("level", "WARN", "text", "No photographs from the field visit"));
        }
        issues.addAll(bureaus.issues(id));
        out.put("issues", issues);
        out.put("clear", issues.stream().noneMatch(i -> "BLOCK".equals(i.get("level"))));
        out.put("loan", Map.of("number", a.number(), "client", a.client(), "amount", a.amount(), "currency", a.currencyCode()));
        return out;
    }

    @PutMapping("/applications/{id}/credit-docs")
    @PreAuthorize("hasAuthority('LON.CREDIT.EDIT')")
    Map<String, Object> creditDocs(@PathVariable long id, @Valid @RequestBody Docs docs) {
        RequestContext c = RequestContext.get();
        accounts.find(id);
        for (DocItem d : docs.items()) {
            if (jdbc.sql("select count(*) from loan_list_item where id = ? and company_id = ? and tenant_id = ? and kind = 'DOC'").params(d.itemId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
                throw ApiException.bad("Unknown document");
            }
            jdbc.sql("insert into loan_credit_doc (application_id, item_id, tenant_id, received, note) values (?, ?, ?, ?, ?) on duplicate key update received = values(received), note = values(note)")
                    .params(id, d.itemId(), c.tenantId(), d.received(), blank(d.note())).update();
        }
        return creditReview(id);
    }

    @PostMapping("/applications/{id}/credit-review/recommend")
    @PreAuthorize("hasAuthority('LON.CREDIT.EDIT')")
    Map<String, Object> recommend(@PathVariable long id, @Valid @RequestBody Note n) {
        RequestContext c = RequestContext.get();
        LoanAccountController.Application a = accounts.lock(id);
        LoanAccountController.require(a, "PENDING");
        Map<String, Object> state = jdbc.sql("select submitted_on, submitted_by from loan_application where id = ?").param(id).query().singleRow();
        if (state.get("submitted_on") == null) {
            throw ApiException.bad("The loan officer has not sent this loan to credit yet");
        }
        if (c.actor().equalsIgnoreCase(String.valueOf(state.get("submitted_by")))) {
            throw ApiException.bad("The credit review must be done by someone other than the loan officer who sent the loan");
        }
        Map<String, Object> review = creditReview(id);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> issues = (List<Map<String, Object>>) review.get("issues");
        List<String> blocks = issues.stream().filter(i -> "BLOCK".equals(i.get("level"))).map(i -> String.valueOf(i.get("text"))).toList();
        if (!blocks.isEmpty()) {
            throw ApiException.bad("Cannot recommend yet: " + String.join("; ", blocks));
        }
        jdbc.sql("update loan_application set credit_status = 'RECOMMENDED', credit_by = ?, credit_on = curdate(), credit_note = ? where id = ?").params(c.actor(), n.note().trim(), id).update();
        logs.audit("CREDIT_RECOMMENDED", "LoanApplication", id, null, n);
        return creditReview(id);
    }

    @PostMapping("/applications/{id}/credit-review/return")
    @PreAuthorize("hasAuthority('LON.CREDIT.EDIT')")
    Map<String, Object> returnToOfficer(@PathVariable long id, @Valid @RequestBody Note n) {
        RequestContext c = RequestContext.get();
        LoanAccountController.Application a = accounts.lock(id);
        LoanAccountController.require(a, "PENDING");
        jdbc.sql("update loan_application set credit_status = 'RETURNED', credit_by = ?, credit_on = curdate(), credit_note = ?, submitted_on = null where id = ?").params(c.actor(), n.note().trim(), id).update();
        logs.audit("CREDIT_RETURNED", "LoanApplication", id, null, n);
        return creditReview(id);
    }

    // ---- what the loan officer does with clients, and what is still to do

    private String nameOf(Long userId) {
        return userId == null ? null : jdbc.sql("select full_name from app_user where id = ?").param(userId).query(String.class).optional().orElse(null);
    }

    @PostMapping("/activities")
    @PreAuthorize("hasAuthority('LON.ACTIVITY.CREATE')")
    Map<String, Object> addActivity(@Valid @RequestBody ActivityRequest r) {
        RequestContext c = RequestContext.get();
        seedList(jdbc, "ACTIVITY");
        if (r.applicationId() == null && r.clientId() == null) {
            throw ApiException.bad("Say which loan or client the activity is about");
        }
        if (jdbc.sql("select count(*) from loan_list_item where company_id = ? and tenant_id = ? and kind = 'ACTIVITY' and name = ? and active").params(c.companyId(), c.tenantId(), r.kind()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of the activity types");
        }
        Long client = r.clientId();
        String label;
        if (r.applicationId() != null) {
            LoanAccountController.Application a = accounts.find(r.applicationId());
            client = a.clientId();
            label = a.client() + " (" + a.number() + ")";
        } else {
            label = jdbc.sql("select full_name from loan_client where id = ? and company_id = ? and tenant_id = ?").params(client, c.companyId(), c.tenantId()).query(String.class).optional().orElseThrow(ApiException::notFound);
        }
        if (r.occurredAt() != null && r.occurredAt().isAfter(LocalDateTime.now().plusMinutes(5))) {
            throw ApiException.bad("An activity cannot be in the future: add a task for what is still to do");
        }
        if (r.promiseDate() != null && r.promiseDate().isBefore(LocalDate.now())) {
            throw ApiException.bad("The date the client promised to pay cannot be in the past");
        }
        var key = new org.springframework.jdbc.support.GeneratedKeyHolder();
        jdbc.sql("insert into loan_activity (tenant_id, company_id, application_id, client_id, officer_id, officer_name, kind, occurred_at, outcome, promise_date, promise_amount, follow_up_on, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(c.tenantId(), c.companyId(), r.applicationId(), client, c.userId(), nameOf(c.userId()), r.kind(), r.occurredAt() == null ? LocalDateTime.now() : r.occurredAt(), blank(r.outcome()), r.promiseDate(),
                        r.promiseAmount(), r.followUpOn()).update(key);
        long id = key.getKey().longValue();
        if (r.followUpOn() != null) {
            addTask(new TaskRequest(r.applicationId(), client, "Follow up with " + label + " (after: " + r.kind().toLowerCase(Locale.ROOT) + ")", r.followUpOn(), null));
        }
        if (r.promiseDate() != null) {
            addTask(new TaskRequest(r.applicationId(), client, "Collect the payment " + label + " promised" + (r.promiseAmount() == null ? "" : " (" + r.promiseAmount().setScale(2, RoundingMode.HALF_UP) + ")"), r.promiseDate(), null));
        }
        return Map.of("id", id);
    }

    @GetMapping("/activities")
    @PreAuthorize("hasAuthority('LON.ACTIVITY.VIEW')")
    PageResult<Map<String, Object>> activities(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        boolean all = c.permissions().contains("LON.PORTFOLIO.VIEW");
        Long officer = params.containsKey("officerId") && !params.get("officerId").isBlank() ? Long.valueOf(params.get("officerId")) : all ? null : c.userId();
        if (!all && officer != null && !officer.equals(c.userId())) {
            throw ApiException.forbidden("You can only see your own activities");
        }
        Long app = params.containsKey("applicationId") && !params.get("applicationId").isBlank() ? Long.valueOf(params.get("applicationId")) : null;
        Long client = params.containsKey("clientId") && !params.get("clientId").isBlank() ? Long.valueOf(params.get("clientId")) : null;
        LocalDate from = params.containsKey("from") && !params.get("from").isBlank() ? LocalDate.parse(params.get("from")) : null;
        LocalDate to = params.containsKey("to") && !params.get("to").isBlank() ? LocalDate.parse(params.get("to")) : null;
        List<Map<String, Object>> rows = jdbc.sql("""
                        select y.id, y.kind, cast(y.occurred_at as char) occurredAt, y.outcome, cast(y.promise_date as char) promiseDate, y.promise_amount promiseAmount, cast(y.follow_up_on as char) followUpOn,
                               y.officer_name officer, y.officer_id officerId, k.full_name client, y.client_id clientId, a.number loan, y.application_id applicationId
                        from loan_activity y left join loan_client k on k.id = y.client_id left join loan_application a on a.id = y.application_id
                        where y.company_id = :company and y.tenant_id = :tenant and (:officer is null or y.officer_id = :officer) and (:app is null or y.application_id = :app) and (:client is null or y.client_id = :client)
                          and (:from is null or y.occurred_at >= :from) and (:to is null or y.occurred_at < date_add(:to, interval 1 day))
                        order by y.occurred_at desc, y.id desc limit 3000""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("officer", officer).param("app", app).param("client", client).param("from", from).param("to", to).query().listOfRows();
        return Listing.inMemory(rows, params, r -> r.get("client") + " " + r.get("loan") + " " + r.get("kind") + " " + r.get("outcome"));
    }

    @PostMapping("/tasks")
    @PreAuthorize("hasAuthority('LON.ACTIVITY.CREATE')")
    Map<String, Object> addTask(@Valid @RequestBody TaskRequest r) {
        RequestContext c = RequestContext.get();
        Long officer = r.officerId() == null ? c.userId() : r.officerId();
        if (officer != null && !officer.equals(c.userId()) && !c.permissions().contains("LON.PORTFOLIO.VIEW")) {
            throw ApiException.forbidden("You can only add tasks for yourself");
        }
        Long client = r.clientId();
        if (r.applicationId() != null) {
            client = accounts.find(r.applicationId()).clientId();
        }
        var key = new org.springframework.jdbc.support.GeneratedKeyHolder();
        jdbc.sql("insert into loan_task (tenant_id, company_id, officer_id, application_id, client_id, title, due_on, status, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, utc_timestamp(6))")
                .params(c.tenantId(), c.companyId(), officer, r.applicationId(), client, r.title().trim(), r.dueOn(), c.actor()).update(key);
        return Map.of("id", key.getKey().longValue());
    }

    @GetMapping("/tasks")
    @PreAuthorize("hasAuthority('LON.ACTIVITY.VIEW')")
    Map<String, Object> tasks(@RequestParam(required = false) Long officerId, @RequestParam(defaultValue = "OPEN") String status) {
        RequestContext c = RequestContext.get();
        boolean all = c.permissions().contains("LON.PORTFOLIO.VIEW");
        Long officer = officerId != null ? officerId : c.userId();
        if (!all && !Objects.equals(officer, c.userId())) {
            throw ApiException.forbidden("You can only see your own tasks");
        }
        List<Map<String, Object>> rows = jdbc.sql("""
                        select t.id, t.title, cast(t.due_on as char) dueOn, t.status, cast(t.done_on as char) doneOn, t.done_note doneNote, t.auto_key is not null automatic, k.full_name client, t.client_id clientId, a.number loan, t.application_id applicationId,
                               greatest(datediff(curdate(), t.due_on), 0) daysLate, u.full_name officer
                        from loan_task t left join loan_client k on k.id = t.client_id left join loan_application a on a.id = t.application_id left join app_user u on u.id = t.officer_id
                        where t.company_id = :company and t.tenant_id = :tenant and (:officer is null or t.officer_id = :officer) and (:all = 'ALL' or t.status = :status)
                        order by t.due_on, t.id limit 1000""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("officer", officer).param("all", status).param("status", status).query().listOfRows();
        rows.forEach(r -> r.put("automatic", r.get("automatic") instanceof Number n ? n.intValue() != 0 : r.get("automatic")));
        long today = rows.stream().filter(r -> "OPEN".equals(r.get("status")) && r.get("dueOn").equals(LocalDate.now().toString())).count();
        long late = rows.stream().filter(r -> "OPEN".equals(r.get("status")) && ((Number) r.get("daysLate")).intValue() > 0).count();
        return Map.of("tasks", rows, "dueToday", today, "overdue", late);
    }

    @PostMapping("/tasks/{id}/done")
    @PreAuthorize("hasAuthority('LON.ACTIVITY.EDIT')")
    void done(@PathVariable long id, @Valid @RequestBody Done d) {
        RequestContext c = RequestContext.get();
        Map<String, Object> t = jdbc.sql("select officer_id, status from loan_task where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        if (!c.permissions().contains("LON.PORTFOLIO.VIEW") && !Objects.equals(t.get("officer_id") == null ? null : ((Number) t.get("officer_id")).longValue(), c.userId())) {
            throw ApiException.forbidden("This task belongs to another officer");
        }
        jdbc.sql("update loan_task set status = 'DONE', done_on = curdate(), done_note = ? where id = ?").params(blank(d.note()), id).update();
    }

    @DeleteMapping("/tasks/{id}")
    @PreAuthorize("hasAuthority('LON.ACTIVITY.EDIT')")
    void deleteTask(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("delete from loan_task where id = ? and company_id = ? and tenant_id = ? and auto_key is null and (officer_id = ? or ?)").params(id, c.companyId(), c.tenantId(), c.userId(), c.permissions().contains("LON.PORTFOLIO.VIEW")).update() == 0) {
            throw ApiException.bad("Only a task you added yourself can be removed");
        }
    }

    /** What each officer has done with the money lent to his clients: loans held, arrears, calls made, and loans in arrears nobody has touched. */
    @GetMapping("/activities/summary")
    @PreAuthorize("hasAuthority('LON.ACTIVITY.VIEW')")
    List<Map<String, Object>> summary(@RequestParam(required = false) LocalDate from, @RequestParam(required = false) LocalDate to) {
        RequestContext c = RequestContext.get();
        boolean all = c.permissions().contains("LON.PORTFOLIO.VIEW");
        LocalDate start = from == null ? LocalDate.now().minusDays(30) : from, end = to == null ? LocalDate.now() : to;
        String late = "exists (select 1 from loan_schedule s where s.application_id = a.id and s.due_date < curdate() and s.principal + s.interest > s.principal_paid + s.interest_paid + s.interest_waived)";
        return jdbc.sql("""
                        select u.id officerId, u.full_name officer,
                          (select count(*) from loan_application a where a.officer_id = u.id and a.company_id = :company and a.status = 'DISBURSED') running,
                          (select coalesce(sum(a.base_outstanding), 0) from loan_application a where a.officer_id = u.id and a.company_id = :company and a.status = 'DISBURSED') outstanding,
                          (select count(*) from loan_application a where a.officer_id = u.id and a.company_id = :company and a.status = 'DISBURSED' and %1$s) inArrears,
                          (select count(*) from loan_application a where a.officer_id = u.id and a.company_id = :company and a.status = 'DISBURSED' and %1$s
                              and not exists (select 1 from loan_activity y where y.application_id = a.id and y.occurred_at >= date_sub(now(), interval 7 day))) untouched,
                          (select count(*) from loan_application a where a.officer_id = u.id and a.company_id = :company and a.status in ('PENDING', 'SUBMITTED', 'APPROVED')) inPipeline,
                          (select count(*) from loan_activity y where y.officer_id = u.id and y.company_id = :company and y.occurred_at >= :from and y.occurred_at < date_add(:to, interval 1 day)) activities,
                          (select cast(max(y.occurred_at) as char) from loan_activity y where y.officer_id = u.id and y.company_id = :company) lastActivity,
                          (select count(*) from loan_task t where t.officer_id = u.id and t.company_id = :company and t.status = 'OPEN' and t.due_on < curdate()) overdueTasks,
                          (select count(*) from loan_task t where t.officer_id = u.id and t.company_id = :company and t.status = 'OPEN') openTasks
                        from app_user u where u.id in (select officer_id from loan_application where company_id = :company and officer_id is not null union select officer_id from loan_activity where company_id = :company and officer_id is not null)
                          and (:all or u.id = :me) order by u.full_name""".formatted(late))
                .param("company", c.companyId()).param("from", start).param("to", end).param("all", all).param("me", c.userId() == null ? -1 : c.userId()).query().listOfRows();
    }

    // ---- reminders to clients and tasks for the officer, made every day

    @PostMapping("/reminders/run")
    @PreAuthorize("hasAuthority('LON.ACTIVITY.EDIT')")
    Map<String, Object> runNow() {
        RequestContext c = RequestContext.get();
        return reminders(c.companyId(), c.tenantId(), LocalDate.now());
    }

    Map<String, Object> reminders(long company, long tenant, LocalDate today) {
        int smsCount = 0, tasks = 0;
        List<Map<String, Object>> due = jdbc.sql("""
                        select s.id sid, s.instalment_no no, s.due_date dueDate, s.principal + s.interest + s.penalty_charged - s.principal_paid - s.interest_paid - s.interest_waived - s.penalty_paid owing,
                               a.id appId, a.number, a.currency_code currency, a.officer_id officerId, k.id clientId, k.phone, coalesce(k.first_name, k.full_name) name, k.full_name fullName, p.reminder_days reminderDays
                        from loan_schedule s join loan_application a on a.id = s.application_id join loan_client k on k.id = a.client_id join loan_product p on p.id = a.product_id
                        where a.company_id = ? and a.tenant_id = ? and a.status = 'DISBURSED' and s.principal + s.interest > s.principal_paid + s.interest_paid + s.interest_waived
                          and s.due_date <= date_add(?, interval 31 day) and s.due_date >= date_sub(?, interval 400 day)""").params(company, tenant, today, today).query().listOfRows();
        for (Map<String, Object> r : due) {
            long sid = ((Number) r.get("sid")).longValue();
            LocalDate dueDate = ((java.sql.Date) r.get("dueDate")).toLocalDate();
            long late = java.time.temporal.ChronoUnit.DAYS.between(dueDate, today);
            int before = ((Number) r.get("reminderDays")).intValue();
            String kind = late == 0 ? "DUE" : late < 0 && before > 0 && -late == before ? "BEFORE" : late == 1 || late == 7 || late == 14 || late == 30 ? "L" + late : null;
            BigDecimal owing = ((BigDecimal) r.get("owing")).setScale(2, RoundingMode.HALF_UP);
            if (kind != null && jdbc.sql("insert ignore into loan_reminder (schedule_id, kind, sent_on) values (?, ?, ?)").params(sid, kind, today).update() == 1) {
                String phone = (String) r.get("phone");
                if (phone != null && !phone.isBlank()) {
                    String text = switch (kind) {
                        case "BEFORE" -> "Hello " + r.get("name") + ", a reminder: your loan instalment of " + r.get("currency") + " " + owing + " (loan " + r.get("number") + ") is due on " + dueDate + ".";
                        case "DUE" -> "Hello " + r.get("name") + ", your loan instalment of " + r.get("currency") + " " + owing + " (loan " + r.get("number") + ") is due today. Please pay today.";
                        default -> "Hello " + r.get("name") + ", your loan instalment of " + r.get("currency") + " " + owing + " (loan " + r.get("number") + ") was due on " + dueDate + " and is " + late + " days late. Please pay now to avoid more charges.";
                    };
                    sms.later(phone, text, "LOAN", "LoanApplication", ((Number) r.get("appId")).longValue(), "loanrem-" + sid + "-" + kind);
                    smsCount++;
                }
            }
            if (late >= 0 && r.get("officerId") != null) {
                String title = (late == 0 ? "Collect today: " : "Overdue " + late + " days: ") + r.get("fullName") + ", instalment " + r.get("no") + " of " + r.get("number") + " (" + owing + ")";
                tasks += jdbc.sql("insert ignore into loan_task (tenant_id, company_id, officer_id, application_id, client_id, title, due_on, status, created_by, auto_key, created_at) values (?, ?, ?, ?, ?, ?, ?, 'OPEN', 'system', ?, utc_timestamp(6))")
                        .params(tenant, company, r.get("officerId"), r.get("appId"), r.get("clientId"), title.length() > 250 ? title.substring(0, 250) : title, dueDate, "DUE:" + sid).update();
            }
        }
        jdbc.sql("""
                        update loan_task t join loan_schedule s on s.id = cast(substring(t.auto_key, 5) as unsigned) set t.status = 'DONE', t.done_on = ?, t.done_note = 'Paid'
                        where t.company_id = ? and t.tenant_id = ? and t.status = 'OPEN' and t.auto_key like 'DUE:%' and s.principal + s.interest <= s.principal_paid + s.interest_paid + s.interest_waived""").params(today, company, tenant).update();
        return Map.of("sms", smsCount, "tasks", tasks);
    }
}
