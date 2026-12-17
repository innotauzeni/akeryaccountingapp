package com.telaccount.accounting.documents;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.storage.StorageService;
import com.telaccount.accounting.transport.TransportLists;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.util.*;

/**
 * The document library. A document sits in a folder; a restricted folder (and everything under it) is only seen by the roles given
 * to it. Every change of file is a new version, a check-out stops two people overwriting each other, a document can be sent along a
 * route of review, approval and signature, and every look, download and change is recorded.
 */
@RestController
@RequestMapping("/api/documents")
@Transactional
class DocumentsController {
    record FolderRequest(@NotBlank @Size(max = 120) String name, Long parentId, boolean restricted, @Positive @Max(100) Integer retentionYears,
                         List<@Valid Access> access) {
    }

    record Access(@NotNull Long roleId, boolean canEdit) {
    }

    record Details(@NotBlank @Size(max = 200) String title, @NotNull Long folderId, String docType, @Size(max = 300) String tags,
                   @Size(max = 1000) String description, Long partyId, LocalDate expiryDate) {
    }

    record RouteRequest(@NotBlank @Size(max = 100) String name, @NotEmpty @Size(max = 8) List<@Valid @NotNull Step> steps) {
    }

    record Step(@NotBlank @Pattern(regexp = "REVIEW|APPROVE|SIGN") String action, Long roleId, @Size(max = 190) String email) {
    }

    record Submit(@NotNull Long routeId) {
    }

    record Decide(@NotNull Boolean approve, @Size(max = 300) String comment, @Size(max = 150) String signatureName, @Size(max = 100) String password) {
    }

    private record Folder(long id, Long parentId, String name, boolean restricted, Integer retentionYears) {
    }

    private record Doc(long id, long folderId, String ref, String title, String status, int versionNo, String checkedOutBy, String createdBy) {
    }

    private final JdbcClient jdbc;
    private final StorageService storage;
    private final TransportLists lists;
    private final PasswordEncoder passwords;
    private final LogService logs;

    DocumentsController(JdbcClient jdbc, StorageService storage, TransportLists lists, PasswordEncoder passwords, LogService logs) {
        this.jdbc = jdbc;
        this.storage = storage;
        this.lists = lists;
        this.passwords = passwords;
        this.logs = logs;
    }

    // ---- folders and what a person may do with them

    /** For each folder the person may see: true when they may also add to it and change what is in it. */
    private Map<Long, Boolean> rights(List<Folder> folders) {
        RequestContext c = ctx();
        boolean admin = c.permissions().contains("DMS.ADMIN.EDIT");
        boolean writer = c.permissions().contains("DMS.DOCUMENT.CREATE") || c.permissions().contains("DMS.DOCUMENT.EDIT");
        Set<Long> mine = new HashSet<>(myRoles());
        Map<Long, List<Map<String, Object>>> access = new HashMap<>();
        jdbc.sql("select a.folder_id, a.role_id, a.can_edit from dms_folder_access a join dms_folder f on f.id = a.folder_id where f.company_id = ? and f.tenant_id = ?")
                .params(c.companyId(), c.tenantId()).query().listOfRows()
                .forEach(r -> access.computeIfAbsent(((Number) r.get("folder_id")).longValue(), k -> new ArrayList<>()).add(r));
        Map<Long, Folder> byId = new HashMap<>();
        folders.forEach(f -> byId.put(f.id(), f));
        Map<Long, Boolean> out = new HashMap<>();
        for (Folder f : folders) {
            boolean see = true, edit = writer;
            // every restricted folder on the way up has to let the person in
            for (Folder at = f; at != null; at = at.parentId() == null ? null : byId.get(at.parentId())) {
                if (!at.restricted()) {
                    continue;
                }
                boolean in = false, may = false;
                for (Map<String, Object> a : access.getOrDefault(at.id(), List.of())) {
                    if (mine.contains(((Number) a.get("role_id")).longValue())) {
                        in = true;
                        may |= (Boolean) a.get("can_edit");
                    }
                }
                see &= in;
                edit &= may;
            }
            if (admin) {
                out.put(f.id(), true);
            } else if (see) {
                out.put(f.id(), edit);
            }
        }
        return out;
    }

    private List<Folder> folders() {
        RequestContext c = ctx();
        return jdbc.sql("select id, parent_id parentId, name, restricted, retention_years retentionYears from dms_folder where company_id = ? and tenant_id = ? order by name")
                .params(c.companyId(), c.tenantId()).query(Folder.class).list();
    }

    private List<Long> myRoles() {
        RequestContext c = ctx();
        return jdbc.sql("select distinct role_id from user_branch_access where user_id = ? and company_id = ? and tenant_id = ? and not is_deleted")
                .params(c.userId(), c.companyId(), c.tenantId()).query(Long.class).list();
    }

    @GetMapping("/options")
    @PreAuthorize("hasAuthority('DMS.DOCUMENT.VIEW')")
    Map<String, Object> options() {
        RequestContext c = ctx();
        List<Map<String, Object>> types = lists.options("DOC_TYPE");
        List<Folder> all = folders();
        Map<Long, Boolean> rights = rights(all);
        List<Map<String, Object>> visible = new ArrayList<>();
        for (Folder f : all) {
            if (rights.containsKey(f.id())) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", f.id());
                m.put("parentId", f.parentId());
                m.put("name", f.name());
                m.put("path", path(f, all));
                m.put("restricted", f.restricted());
                m.put("retentionYears", f.retentionYears());
                m.put("canEdit", rights.get(f.id()));
                if (c.permissions().contains("DMS.ADMIN.EDIT")) {
                    m.put("access", jdbc.sql("select role_id roleId, can_edit canEdit from dms_folder_access where folder_id = ?").param(f.id()).query().listOfRows());
                }
                visible.add(m);
            }
        }
        visible.sort(Comparator.comparing(m -> (String) m.get("path")));
        return Map.of("folders", visible, "types", types,
                "routes", routes(),
                "roles", jdbc.sql("select id, name from role where tenant_id = ? and (company_id = ? or company_id is null) and not is_deleted order by name").params(c.tenantId(), c.companyId()).query().listOfRows(),
                "parties", jdbc.sql("select id, name from party where company_id = ? and tenant_id = ? and not is_deleted order by name limit 500").params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    private static String path(Folder f, List<Folder> all) {
        String out = f.name();
        for (Long p = f.parentId(); p != null; ) {
            long id = p;
            Folder up = all.stream().filter(x -> x.id() == id).findFirst().orElse(null);
            if (up == null) {
                break;
            }
            out = up.name() + " / " + out;
            p = up.parentId();
        }
        return out;
    }

    @PostMapping("/folders")
    @PreAuthorize("hasAuthority('DMS.ADMIN.EDIT')")
    Map<String, Object> addFolder(@Valid @RequestBody FolderRequest r) {
        RequestContext c = ctx();
        if (r.parentId() != null && folders().stream().noneMatch(f -> f.id() == r.parentId())) {
            throw ApiException.bad("Unknown parent folder");
        }
        var key = new GeneratedKeyHolder();
        jdbc.sql("insert into dms_folder (tenant_id, company_id, parent_id, name, restricted, retention_years) values (?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.parentId(), r.name().trim(), r.restricted(), r.retentionYears())).update(key);
        long id = key.getKey().longValue();
        access(id, r);
        logs.audit("CREATE", "Folder", id, null, r);
        return Map.of("id", id);
    }

    @PutMapping("/folders/{id}")
    @PreAuthorize("hasAuthority('DMS.ADMIN.EDIT')")
    void editFolder(@PathVariable long id, @Valid @RequestBody FolderRequest r) {
        if (folders().stream().noneMatch(f -> f.id() == id)) {
            throw ApiException.notFound();
        }
        jdbc.sql("update dms_folder set name = ?, restricted = ?, retention_years = ? where id = ?").params(Arrays.asList(r.name().trim(), r.restricted(), r.retentionYears(), id)).update();
        access(id, r);
        logs.audit("UPDATE", "Folder", id, null, r);
    }

    private void access(long folder, FolderRequest r) {
        RequestContext c = ctx();
        jdbc.sql("delete from dms_folder_access where folder_id = ?").param(folder).update();
        if (!r.restricted() || r.access() == null) {
            return;
        }
        Set<Long> seen = new HashSet<>();
        for (Access a : r.access()) {
            if (seen.add(a.roleId()) && jdbc.sql("select count(*) from role where id = ? and tenant_id = ?").params(a.roleId(), c.tenantId()).query(Long.class).single() == 1) {
                jdbc.sql("insert into dms_folder_access (folder_id, role_id, can_edit) values (?, ?, ?)").params(folder, a.roleId(), a.canEdit()).update();
            }
        }
    }

    // ---- finding

    @GetMapping
    @PreAuthorize("hasAuthority('DMS.DOCUMENT.VIEW')")
    Map<String, Object> search(@RequestParam(defaultValue = "") String q, @RequestParam(required = false) Long folderId,
                               @RequestParam(required = false) String type, @RequestParam(required = false) String status,
                               @RequestParam(required = false) Long partyId, @RequestParam(defaultValue = "0") int page) {
        RequestContext c = ctx();
        List<Folder> all = folders();
        Set<Long> allowed = new HashSet<>(rights(all).keySet());
        if (folderId != null) {
            // a folder shows what is in it and under it
            Set<Long> under = new HashSet<>(Set.of(folderId));
            for (boolean more = true; more; ) {
                more = false;
                for (Folder f : all) {
                    more |= f.parentId() != null && under.contains(f.parentId()) && under.add(f.id());
                }
            }
            allowed.retainAll(under);
        }
        if (allowed.isEmpty()) {
            return Map.of("total", 0, "items", List.of());
        }
        String words = q.trim();
        String where = """
                 from dms_document d join dms_folder f on f.id = d.folder_id join dms_version v on v.document_id = d.id and v.version_no = d.version_no
                 left join party p on p.id = d.party_id
                 where d.company_id = :company and d.tenant_id = :tenant and d.deleted_at is null and d.folder_id in (:folders)
                   and (:type is null or d.doc_type = :type) and (:status is null or d.status = :status) and (:party is null or d.party_id = :party)
                   and (:q = '' or d.title like :like or d.ref like :like or d.tags like :like or d.description like :like or v.file_name like :like
                        or p.name like :like or v.text_content like :like)""";
        var count = jdbc.sql("select count(*)" + where);
        var rows = jdbc.sql("""
                select d.id, d.ref, d.title, d.doc_type docType, d.status, d.version_no versionNo, d.checked_out_by checkedOutBy, cast(d.expiry_date as char) expiryDate,
                  f.name folder, p.name party, v.file_name fileName, v.size_bytes size, cast(d.updated_at as char) updatedAt, d.created_by createdBy,
                  case when :q <> '' and v.text_content like :like then substring(v.text_content, greatest(locate(:q, v.text_content) - 60, 1), 160) end snippet"""
                + " "
                + where + " order by d.updated_at desc, d.id desc limit 50 offset :offset");
        for (var statement : List.of(count, rows)) {
            statement.param("company", c.companyId()).param("tenant", c.tenantId()).param("folders", allowed).param("type", blank(type)).param("status", blank(status))
                    .param("party", partyId).param("q", words).param("like", "%" + words.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
        }
        return Map.of("total", count.query(Long.class).single(), "items", rows.param("offset", Math.max(0, page) * 50).query().listOfRows());
    }

    @GetMapping("/overview")
    @PreAuthorize("hasAuthority('DMS.DOCUMENT.VIEW')")
    Map<String, Object> overview() {
        RequestContext c = ctx();
        Set<Long> allowed = rights(folders()).keySet();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("tasks", jdbc.sql("""
                        select t.id, t.action, d.id documentId, d.ref, d.title, t.submitted_by submittedBy from dms_task t join dms_document d on d.id = t.document_id
                        where t.status = 'OPEN' and d.deleted_at is null and d.company_id = ? and d.tenant_id = ?
                          and (lower(t.assignee_email) = lower(?) or t.role_id in (select role_id from user_branch_access where user_id = ? and company_id = ? and not is_deleted))
                        order by t.id""").params(c.companyId(), c.tenantId(), c.email(), c.userId(), c.companyId()).query().listOfRows());
        if (allowed.isEmpty()) {
            out.put("counts", List.of());
            out.put("expiring", List.of());
            return out;
        }
        out.put("counts", jdbc.sql("select status, count(*) n from dms_document where company_id = :company and deleted_at is null and folder_id in (:folders) group by status")
                .param("company", c.companyId()).param("folders", allowed).query().listOfRows());
        out.put("expiring", jdbc.sql("""
                        select id, ref, title, cast(expiry_date as char) expiryDate from dms_document
                        where company_id = :company and deleted_at is null and status <> 'ARCHIVED' and folder_id in (:folders) and expiry_date <= curdate() + interval 60 day
                        order by expiry_date limit 10""").param("company", c.companyId()).param("folders", allowed).query().listOfRows());
        return out;
    }

    // ---- one document

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('DMS.DOCUMENT.VIEW')")
    Map<String, Object> open(@PathVariable long id) {
        Doc d = doc(id, false);
        RequestContext c = ctx();
        event(id, "VIEW", null);
        Map<String, Object> out = new LinkedHashMap<>(jdbc.sql("""
                select d.id, d.ref, d.title, d.folder_id folderId, d.doc_type docType, d.tags, d.description, d.party_id partyId, cast(d.expiry_date as char) expiryDate,
                  d.status, d.version_no versionNo, d.checked_out_by checkedOutBy, d.created_by createdBy, cast(d.created_at as char) createdAt
                from dms_document d where d.id = ?""").param(id).query().singleRow());
        out.put("canEdit", Boolean.TRUE.equals(rights(folders()).get(d.folderId())) && c.permissions().contains("DMS.DOCUMENT.EDIT"));
        out.put("versions", jdbc.sql("select version_no versionNo, file_name fileName, content_type contentType, size_bytes size, sha256, comment, uploaded_by uploadedBy, cast(uploaded_at as char) uploadedAt from dms_version where document_id = ? order by version_no desc")
                .param(id).query().listOfRows());
        out.put("tasks", jdbc.sql("""
                select t.id, t.version_no versionNo, t.seq, t.action, t.status, coalesce(r.name, t.assignee_email) assignee, t.decided_by decidedBy,
                  cast(t.decided_at as char) decidedAt, t.comment, t.signature_name signatureName, t.signed_hash signedHash,
                  (t.status = 'OPEN' and (lower(t.assignee_email) = lower(?) or t.role_id in (select role_id from user_branch_access where user_id = ? and company_id = ? and not is_deleted))) mine
                from dms_task t left join role r on r.id = t.role_id where t.document_id = ? order by t.id""")
                .params(c.email(), c.userId(), c.companyId(), id).query().listOfRows());
        out.put("events", jdbc.sql("select action, detail, actor, ip, cast(at as char) at from dms_event where document_id = ? order by id desc limit 100").param(id).query().listOfRows());
        return out;
    }

    @PostMapping(consumes = "multipart/form-data")
    @PreAuthorize("hasAuthority('DMS.DOCUMENT.CREATE')")
    Map<String, Object> add(@RequestParam MultipartFile file, @RequestParam String title, @RequestParam long folderId,
                            @RequestParam(required = false) String docType, @RequestParam(required = false) String tags,
                            @RequestParam(required = false) String description, @RequestParam(required = false) Long partyId,
                            @RequestParam(required = false) LocalDate expiryDate) throws IOException {
        Details d = checked(new Details(title, folderId, blank(docType), tags, description, partyId, expiryDate));
        RequestContext c = ctx();
        int seq = jdbc.sql("select coalesce(max(seq), 0) + 1 from dms_document where company_id = ? for update").param(c.companyId()).query(Integer.class).single();
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into dms_document (tenant_id, company_id, folder_id, seq, ref, title, doc_type, tags, description, party_id, expiry_date, created_by, created_at, updated_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6), utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), d.folderId(), seq, "DOC-%05d".formatted(seq), d.title().trim(), d.docType(), d.tags(), d.description(),
                        d.partyId(), d.expiryDate(), c.actor())).update(key);
        long id = key.getKey().longValue();
        version(id, 1, file, "First version");
        event(id, "UPLOAD", file.getOriginalFilename());
        return Map.of("id", id, "ref", "DOC-%05d".formatted(seq));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('DMS.DOCUMENT.EDIT')")
    void edit(@PathVariable long id, @Valid @RequestBody Details r) {
        editable(id);
        Details d = checked(r);
        jdbc.sql("update dms_document set folder_id = ?, title = ?, doc_type = ?, tags = ?, description = ?, party_id = ?, expiry_date = ?, updated_at = utc_timestamp(6) where id = ?")
                .params(Arrays.asList(d.folderId(), d.title().trim(), blank(d.docType()), d.tags(), d.description(), d.partyId(), d.expiryDate(), id)).update();
        event(id, "EDIT", "Details changed");
    }

    private Details checked(Details d) {
        if (d.title() == null || d.title().isBlank() || d.title().length() > 200) {
            throw ApiException.bad("Give the document a title of up to 200 characters");
        }
        lists.require("DOC_TYPE", d.docType());
        if (!Boolean.TRUE.equals(rights(folders()).get(d.folderId()))) {
            throw ApiException.forbidden("You may not add documents to that folder");
        }
        RequestContext c = ctx();
        if (d.partyId() != null && jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ?").params(d.partyId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown customer or supplier");
        }
        return d;
    }

    @PostMapping(value = "/{id}/versions", consumes = "multipart/form-data")
    @PreAuthorize("hasAuthority('DMS.DOCUMENT.EDIT')")
    Map<String, Object> newVersion(@PathVariable long id, @RequestParam MultipartFile file, @RequestParam(required = false) String comment) throws IOException {
        Doc d = editable(id);
        if (d.status().equals("IN_REVIEW")) {
            throw ApiException.bad("It is being reviewed. Wait for the decision before changing the file");
        }
        int next = d.versionNo() + 1;
        version(id, next, file, comment);
        // the earlier approval was for the earlier file
        jdbc.sql("update dms_document set version_no = ?, status = 'DRAFT', checked_out_by = null, checked_out_at = null, updated_at = utc_timestamp(6) where id = ?").params(next, id).update();
        event(id, "NEW_VERSION", "Version " + next + (comment == null || comment.isBlank() ? "" : ": " + comment.trim()));
        return Map.of("versionNo", next);
    }

    private void version(long document, int number, MultipartFile file, String comment) throws IOException {
        byte[] content = file.getBytes();
        StorageService.Stored stored = storage.save(file.getOriginalFilename(), content, "DMS", "DMS_DOCUMENT", document);
        jdbc.sql("""
                        insert into dms_version (document_id, version_no, file_id, file_name, content_type, size_bytes, sha256, comment, text_content, uploaded_by, uploaded_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(document, number, stored.id(), stored.fileName(), stored.contentType(), stored.size(), sha256(content),
                        comment == null ? null : cut(comment.trim(), 300), TextExtractor.text(stored.fileName(), content), ctx().actor())).update();
    }

    @GetMapping("/{id}/download")
    @PreAuthorize("hasAuthority('DMS.DOCUMENT.VIEW')")
    ResponseEntity<InputStreamResource> download(@PathVariable long id, @RequestParam(required = false) Integer version) {
        Doc d = doc(id, false);
        int number = version == null ? d.versionNo() : version;
        long file = jdbc.sql("select file_id from dms_version where document_id = ? and version_no = ?").params(id, number).query(Long.class).optional().orElseThrow(ApiException::notFound);
        StorageService.Download f = storage.openAny(file);
        event(id, "DOWNLOAD", "Version " + number);
        return ResponseEntity.ok().header("Content-Type", f.contentType()).header("Content-Length", String.valueOf(f.size()))
                .header("Content-Disposition", ContentDisposition.attachment().filename(f.fileName(), StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff").body(new InputStreamResource(f.content()));
    }

    @PostMapping("/{id}/checkout")
    @PreAuthorize("hasAuthority('DMS.DOCUMENT.EDIT')")
    void checkOut(@PathVariable long id) {
        Doc d = editable(id);
        jdbc.sql("update dms_document set checked_out_by = ?, checked_out_at = utc_timestamp(6) where id = ?").params(ctx().actor(), d.id()).update();
        event(id, "CHECKOUT", null);
    }

    @PostMapping("/{id}/release")
    @PreAuthorize("hasAuthority('DMS.DOCUMENT.EDIT')")
    void release(@PathVariable long id) {
        Doc d = doc(id, true);
        if (d.checkedOutBy() != null && !d.checkedOutBy().equals(ctx().actor()) && !ctx().permissions().contains("DMS.ADMIN.EDIT")) {
            throw ApiException.bad("Only " + d.checkedOutBy() + " or a document administrator can release it");
        }
        jdbc.sql("update dms_document set checked_out_by = null, checked_out_at = null where id = ?").param(id).update();
        event(id, "RELEASE", null);
    }

    @PostMapping("/{id}/archive")
    @PreAuthorize("hasAuthority('DMS.DOCUMENT.EDIT')")
    void archive(@PathVariable long id) {
        editable(id);
        jdbc.sql("update dms_document set status = 'ARCHIVED', updated_at = utc_timestamp(6) where id = ?").param(id).update();
        event(id, "ARCHIVE", null);
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('DMS.DOCUMENT.DELETE')")
    void delete(@PathVariable long id) {
        Doc d = editable(id);
        Integer years = jdbc.sql("select retention_years from dms_folder where id = ?").param(d.folderId()).query((rs, n) -> (Integer) rs.getObject(1)).list().getFirst();
        if (years != null && jdbc.sql("select count(*) from dms_document where id = ? and created_at > utc_timestamp() - interval ? year").params(id, years).query(Long.class).single() > 0) {
            throw ApiException.bad("This folder keeps documents for " + years + " years. Archive it instead");
        }
        jdbc.sql("update dms_document set deleted_at = utc_timestamp(6) where id = ?").param(id).update();
        event(id, "DELETE", d.title());
    }

    // ---- review, approve, sign

    private List<Map<String, Object>> routes() {
        RequestContext c = ctx();
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : jdbc.sql("select id, name from dms_route where company_id = ? and tenant_id = ? order by name").params(c.companyId(), c.tenantId()).query().listOfRows()) {
            Map<String, Object> m = new LinkedHashMap<>(r);
            m.put("steps", jdbc.sql("select s.action, s.role_id roleId, s.assignee_email email, coalesce(o.name, s.assignee_email) assignee from dms_route_step s left join role o on o.id = s.role_id where s.route_id = ? order by s.seq")
                    .param(r.get("id")).query().listOfRows());
            out.add(m);
        }
        return out;
    }

    @PostMapping("/routes")
    @PreAuthorize("hasAuthority('DMS.ADMIN.EDIT')")
    Map<String, Object> addRoute(@Valid @RequestBody RouteRequest r) {
        RequestContext c = ctx();
        var key = new GeneratedKeyHolder();
        jdbc.sql("insert into dms_route (tenant_id, company_id, name) values (?, ?, ?)").params(c.tenantId(), c.companyId(), r.name().trim()).update(key);
        long id = key.getKey().longValue();
        int seq = 1;
        for (Step s : r.steps()) {
            String email = blank(s.email());
            if ((s.roleId() == null) == (email == null)) {
                throw ApiException.bad("Give each step either a role or a person's email address");
            }
            if (s.roleId() != null && jdbc.sql("select count(*) from role where id = ? and tenant_id = ?").params(s.roleId(), c.tenantId()).query(Long.class).single() == 0
                    || email != null && jdbc.sql("select count(*) from app_user where lower(email) = lower(?) and tenant_id = ? and active").params(email, c.tenantId()).query(Long.class).single() == 0) {
                throw ApiException.bad("Unknown role or user on step " + seq);
            }
            jdbc.sql("insert into dms_route_step (route_id, seq, action, role_id, assignee_email) values (?, ?, ?, ?, ?)").params(Arrays.asList(id, seq++, s.action(), s.roleId(), email)).update();
        }
        logs.audit("CREATE", "DocumentRoute", id, null, r);
        return Map.of("id", id);
    }

    @DeleteMapping("/routes/{id}")
    @PreAuthorize("hasAuthority('DMS.ADMIN.EDIT')")
    void deleteRoute(@PathVariable long id) {
        RequestContext c = ctx();
        // documents already on their way keep their own steps
        jdbc.sql("delete from dms_route where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).update();
    }

    @PostMapping("/{id}/submit")
    @PreAuthorize("hasAuthority('DMS.DOCUMENT.EDIT')")
    void submit(@PathVariable long id, @Valid @RequestBody Submit r) {
        Doc d = editable(id);
        if (d.status().equals("IN_REVIEW") || d.status().equals("ARCHIVED")) {
            throw ApiException.bad("It cannot be sent for approval now");
        }
        RequestContext c = ctx();
        List<Map<String, Object>> steps = jdbc.sql("select s.seq, s.action, s.role_id, s.assignee_email from dms_route_step s join dms_route r on r.id = s.route_id where r.id = ? and r.company_id = ? and r.tenant_id = ? order by s.seq")
                .params(r.routeId(), c.companyId(), c.tenantId()).query().listOfRows();
        if (steps.isEmpty()) {
            throw ApiException.bad("Choose an approval route");
        }
        boolean first = true;
        for (Map<String, Object> s : steps) {
            jdbc.sql("insert into dms_task (document_id, version_no, seq, action, role_id, assignee_email, status, submitted_by) values (?, ?, ?, ?, ?, ?, ?, ?)")
                    .params(Arrays.asList(id, d.versionNo(), s.get("seq"), s.get("action"), s.get("role_id"), s.get("assignee_email"), first ? "OPEN" : "WAITING", c.actor())).update();
            first = false;
        }
        jdbc.sql("update dms_document set status = 'IN_REVIEW', checked_out_by = null, checked_out_at = null, updated_at = utc_timestamp(6) where id = ?").param(id).update();
        event(id, "SUBMIT", "Version " + d.versionNo());
    }

    @PostMapping("/tasks/{taskId}/decide")
    @PreAuthorize("hasAuthority('DMS.DOCUMENT.VIEW')")
    void decide(@PathVariable long taskId, @Valid @RequestBody Decide r) {
        RequestContext c = ctx();
        Map<String, Object> t = jdbc.sql("""
                        select t.document_id, t.version_no, t.action, t.submitted_by from dms_task t join dms_document d on d.id = t.document_id
                        where t.id = ? and t.status = 'OPEN' and d.company_id = ? and d.tenant_id = ? and d.deleted_at is null
                          and (lower(t.assignee_email) = lower(?) or t.role_id in (select role_id from user_branch_access where user_id = ? and company_id = ? and not is_deleted))
                        for update""").params(taskId, c.companyId(), c.tenantId(), c.email(), c.userId(), c.companyId())
                .query().listOfRows().stream().findFirst().orElseThrow(() -> ApiException.bad("This is not waiting for you"));
        long document = ((Number) t.get("document_id")).longValue();
        String action = (String) t.get("action"), comment = blank(r.comment());
        if (r.approve() && !action.equals("REVIEW") && c.actor().equalsIgnoreCase((String) t.get("submitted_by"))) {
            throw ApiException.bad("You sent this yourself, so someone else has to " + (action.equals("SIGN") ? "sign" : "approve") + " it");
        }
        if (!r.approve() && comment == null) {
            throw ApiException.bad("Say why you are rejecting it");
        }
        String name = null, hash = null, ip = null;
        if (r.approve() && action.equals("SIGN")) {
            name = blank(r.signatureName());
            String stored = jdbc.sql("select password_hash from app_user where id = ?").param(c.userId()).query(String.class).single();
            if (name == null || r.password() == null || !passwords.matches(r.password(), stored)) {
                throw ApiException.bad("To sign, type your full name and your password");
            }
            hash = jdbc.sql("select sha256 from dms_version where document_id = ? and version_no = ?").params(document, t.get("version_no")).query(String.class).single();
            ip = c.client().ip();
        }
        jdbc.sql("update dms_task set status = ?, decided_by = ?, decided_at = utc_timestamp(6), comment = ?, signature_name = ?, signed_hash = ?, signed_ip = ? where id = ?")
                .params(Arrays.asList(r.approve() ? "DONE" : "REJECTED", c.actor(), comment, name, hash, ip, taskId)).update();
        if (!r.approve()) {
            jdbc.sql("update dms_task set status = 'CANCELLED' where document_id = ? and status = 'WAITING'").param(document).update();
            jdbc.sql("update dms_document set status = 'REJECTED', updated_at = utc_timestamp(6) where id = ?").param(document).update();
            event(document, "REJECT", comment);
            return;
        }
        event(document, action.equals("SIGN") ? "SIGN" : action.equals("REVIEW") ? "REVIEW" : "APPROVE", comment);
        Optional<Long> next = jdbc.sql("select id from dms_task where document_id = ? and status = 'WAITING' order by seq limit 1").param(document).query(Long.class).optional();
        if (next.isPresent()) {
            jdbc.sql("update dms_task set status = 'OPEN' where id = ?").param(next.get()).update();
        } else {
            jdbc.sql("update dms_document set status = 'APPROVED', updated_at = utc_timestamp(6) where id = ?").param(document).update();
        }
    }

    // ---- audit trail

    @GetMapping("/audit")
    @PreAuthorize("hasAuthority('DMS.AUDIT.VIEW')")
    List<Map<String, Object>> audit(@RequestParam(defaultValue = "") String q, @RequestParam(required = false) String action) {
        RequestContext c = ctx();
        return jdbc.sql("""
                        select e.action, e.detail, e.actor, e.ip, cast(e.at as char) at, d.id documentId, d.ref, d.title
                        from dms_event e join dms_document d on d.id = e.document_id
                        where e.company_id = :company and e.tenant_id = :tenant and (:action is null or e.action = :action)
                          and (:q = '' or d.title like concat('%', :q, '%') or d.ref like concat('%', :q, '%') or e.actor like concat('%', :q, '%'))
                        order by e.id desc limit 300""").param("company", c.companyId()).param("tenant", c.tenantId()).param("action", blank(action)).param("q", q.trim())
                .query().listOfRows();
    }

    // ---- helpers

    private RequestContext ctx() {
        RequestContext c = RequestContext.get();
        if (c.companyId() == null) {
            throw ApiException.bad("Select a company first");
        }
        return c;
    }

    /** A document the person may see: its folder lets them in, or it is waiting for them. */
    private Doc doc(long id, boolean lock) {
        RequestContext c = ctx();
        Doc d = jdbc.sql("select id, folder_id folderId, ref, title, status, version_no versionNo, checked_out_by checkedOutBy, created_by createdBy from dms_document "
                        + "where id = ? and company_id = ? and tenant_id = ? and deleted_at is null" + (lock ? " for update" : ""))
                .params(id, c.companyId(), c.tenantId()).query(Doc.class).optional().orElseThrow(ApiException::notFound);
        if (rights(folders()).containsKey(d.folderId())) {
            return d;
        }
        boolean asked = jdbc.sql("""
                        select count(*) from dms_task where document_id = ? and status in ('OPEN', 'DONE')
                          and (lower(assignee_email) = lower(?) or role_id in (select role_id from user_branch_access where user_id = ? and company_id = ? and not is_deleted))""")
                .params(id, c.email(), c.userId(), c.companyId()).query(Long.class).single() > 0;
        if (!asked) {
            throw ApiException.notFound();
        }
        return d;
    }

    /** A document the person may change: an editor of its folder, and not checked out to someone else. */
    private Doc editable(long id) {
        Doc d = doc(id, true);
        if (!Boolean.TRUE.equals(rights(folders()).get(d.folderId()))) {
            throw ApiException.forbidden("You may read this document but not change it");
        }
        if (d.checkedOutBy() != null && !d.checkedOutBy().equals(ctx().actor())) {
            throw ApiException.bad("Checked out by " + d.checkedOutBy() + ". Ask them to finish, or an administrator to release it");
        }
        return d;
    }

    private void event(long document, String action, String detail) {
        RequestContext c = ctx();
        jdbc.sql("insert into dms_event (tenant_id, company_id, document_id, action, detail, actor, ip, at) values (?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), document, action, detail == null ? null : cut(detail, 300), c.actor(), c.client().ip())).update();
    }

    private static String sha256(byte[] content) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static String cut(String s, int max) {
        return s.length() > max ? s.substring(0, max) : s;
    }
}
