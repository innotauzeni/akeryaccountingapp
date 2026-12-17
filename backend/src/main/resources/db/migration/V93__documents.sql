-- Document management: folders with access by role, documents with versions and check-out, review / approve / sign routes, and an audit trail.

CREATE TABLE dms_folder (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, parent_id BIGINT NULL,
    name VARCHAR(120) NOT NULL, restricted BOOLEAN NOT NULL DEFAULT FALSE, retention_years INT NULL,
    KEY ix_dms_folder (company_id), CONSTRAINT fk_dms_folder_parent FOREIGN KEY (parent_id) REFERENCES dms_folder (id)
);
CREATE TABLE dms_folder_access (
    folder_id BIGINT NOT NULL, role_id BIGINT NOT NULL, can_edit BOOLEAN NOT NULL,
    PRIMARY KEY (folder_id, role_id), CONSTRAINT fk_dms_access FOREIGN KEY (folder_id) REFERENCES dms_folder (id) ON DELETE CASCADE
);
CREATE TABLE dms_document (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, folder_id BIGINT NOT NULL,
    seq INT NOT NULL, ref VARCHAR(20) NOT NULL, title VARCHAR(200) NOT NULL, doc_type VARCHAR(40) NULL, tags VARCHAR(300) NULL, description VARCHAR(1000) NULL,
    party_id BIGINT NULL, expiry_date DATE NULL, status VARCHAR(10) NOT NULL DEFAULT 'DRAFT', version_no INT NOT NULL DEFAULT 1,
    checked_out_by VARCHAR(190) NULL, checked_out_at DATETIME(6) NULL,
    created_by VARCHAR(190) NOT NULL, created_at DATETIME(6) NOT NULL, updated_at DATETIME(6) NOT NULL, deleted_at DATETIME(6) NULL,
    UNIQUE KEY uq_dms_ref (company_id, seq), KEY ix_dms_folder_doc (folder_id), KEY ix_dms_expiry (company_id, expiry_date),
    CONSTRAINT fk_dms_doc_folder FOREIGN KEY (folder_id) REFERENCES dms_folder (id)
);
CREATE TABLE dms_version (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, document_id BIGINT NOT NULL, version_no INT NOT NULL, file_id BIGINT NOT NULL,
    file_name VARCHAR(255) NOT NULL, content_type VARCHAR(120) NOT NULL, size_bytes BIGINT NOT NULL, sha256 CHAR(64) NOT NULL,
    comment VARCHAR(300) NULL, text_content MEDIUMTEXT NULL, uploaded_by VARCHAR(190) NOT NULL, uploaded_at DATETIME(6) NOT NULL,
    UNIQUE KEY uq_dms_version (document_id, version_no), CONSTRAINT fk_dms_version FOREIGN KEY (document_id) REFERENCES dms_document (id)
);
CREATE TABLE dms_route (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(100) NOT NULL, KEY ix_dms_route (company_id)
);
CREATE TABLE dms_route_step (
    route_id BIGINT NOT NULL, seq INT NOT NULL, action VARCHAR(8) NOT NULL, role_id BIGINT NULL, assignee_email VARCHAR(190) NULL,
    PRIMARY KEY (route_id, seq), CONSTRAINT fk_dms_step FOREIGN KEY (route_id) REFERENCES dms_route (id) ON DELETE CASCADE
);
CREATE TABLE dms_task (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, document_id BIGINT NOT NULL, version_no INT NOT NULL, seq INT NOT NULL, action VARCHAR(8) NOT NULL,
    role_id BIGINT NULL, assignee_email VARCHAR(190) NULL, status VARCHAR(9) NOT NULL, submitted_by VARCHAR(190) NOT NULL,
    decided_by VARCHAR(190) NULL, decided_at DATETIME(6) NULL, comment VARCHAR(300) NULL, signature_name VARCHAR(150) NULL, signed_hash CHAR(64) NULL, signed_ip VARCHAR(60) NULL,
    KEY ix_dms_task_doc (document_id), KEY ix_dms_task_open (status), CONSTRAINT fk_dms_task FOREIGN KEY (document_id) REFERENCES dms_document (id)
);
CREATE TABLE dms_event (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, document_id BIGINT NOT NULL,
    action VARCHAR(12) NOT NULL, detail VARCHAR(300) NULL, actor VARCHAR(190) NOT NULL, ip VARCHAR(60) NULL, at DATETIME(6) NOT NULL,
    KEY ix_dms_event (document_id), KEY ix_dms_event_company (company_id, at)
);

INSERT INTO system_module (section_id, code, name, icon, sort_order, uuid, created_at)
SELECT id, 'DMS', 'Document Management', 'folder', 9, UUID(), NOW(6) FROM section_module WHERE code = 'FINANCE';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'DMS.DOCUMENT' code, 'Document Library' name, '/documents' route, 1 ord
      UNION ALL SELECT 'DMS.ADMIN', 'Folders and Approval Routes', '/documents/setup', 2
      UNION ALL SELECT 'DMS.LIST', 'Document Lists', '/m/document-lists', 3
      UNION ALL SELECT 'DMS.AUDIT', 'Document Audit Trail', '/documents/audit', 4) x
WHERE m.code = 'DMS';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('DMS.DOCUMENT','VIEW,CREATE,EDIT,DELETE'),('DMS.ADMIN','VIEW,EDIT'),('DMS.LIST','VIEW,CREATE,EDIT'),('DMS.AUDIT','VIEW');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- whoever manages roles gets everything; whoever could keep files gets the library
CREATE TEMPORARY TABLE grant_map (src VARCHAR(60), dst VARCHAR(60));
INSERT INTO grant_map SELECT 'SEC.ROLE.CREATE', name FROM permission WHERE name LIKE 'DMS.%';
INSERT INTO grant_map VALUES ('SET.FILE.VIEW','DMS.DOCUMENT.VIEW'),('SET.FILE.CREATE','DMS.DOCUMENT.CREATE'),('SET.FILE.CREATE','DMS.DOCUMENT.EDIT'),('SET.FILE.VIEW','DMS.LIST.VIEW');
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id, o.name src FROM role_permission rp JOIN permission o ON o.id = rp.permission_id WHERE NOT rp.is_deleted AND o.name IN ('SEC.ROLE.CREATE','SET.FILE.VIEW','SET.FILE.CREATE')) r
JOIN grant_map g ON g.src = r.src JOIN permission n ON n.name = g.dst
GROUP BY r.tenant_id, r.role_id, n.id;
DROP TEMPORARY TABLE grant_map;

INSERT INTO billing_plan_module (plan_id, module_code) SELECT id, 'DMS' FROM billing_plan WHERE code = 'BUSINESS';
INSERT INTO billing_addon (code, name, monthly_price, description, active, module_code)
VALUES ('MOD_DMS','Document management module',30,'Folders, versions, approval and signing, search and audit trail',1,'DMS');
