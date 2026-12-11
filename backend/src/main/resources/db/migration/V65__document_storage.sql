-- Document storage: every file a company uploads is kept in a folder named after the company, with a folder for each branch.
-- Where the folders live (local disk, or an S3-compatible bucket such as Cloudflare R2) is chosen once by the platform owner.
CREATE TABLE storage_config (
  id TINYINT PRIMARY KEY, provider VARCHAR(10) NOT NULL DEFAULT 'LOCAL', local_path VARCHAR(300) NULL,
  endpoint VARCHAR(300) NULL, region VARCHAR(40) NULL, bucket VARCHAR(100) NULL, access_key VARCHAR(200) NULL, secret_cipher VARCHAR(800) NULL,
  path_style BOOLEAN NOT NULL DEFAULT TRUE, max_file_mb INT NOT NULL DEFAULT 20, updated_by VARCHAR(190), updated_at DATETIME(6) NULL
);
INSERT INTO storage_config (id, provider, max_file_mb) VALUES (1, 'LOCAL', 20);

CREATE TABLE stored_file (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NULL,
  provider VARCHAR(10) NOT NULL, object_key VARCHAR(600) NOT NULL, file_name VARCHAR(200) NOT NULL, content_type VARCHAR(100) NOT NULL,
  size_bytes BIGINT NOT NULL, purpose VARCHAR(30) NOT NULL DEFAULT 'DOCUMENT', entity_type VARCHAR(30) NULL, entity_id BIGINT NULL,
  uploaded_by VARCHAR(190), uploaded_at DATETIME(6) NOT NULL, deleted_at DATETIME(6) NULL,
  KEY ix_file_company (tenant_id, company_id, branch_id, deleted_at), KEY ix_file_entity (tenant_id, entity_type, entity_id)
);

-- What each plan includes, and what extra storage costs
ALTER TABLE billing_plan ADD included_storage_gb DECIMAL(8,2) NOT NULL DEFAULT 1, ADD storage_price_per_gb DECIMAL(8,4) NOT NULL DEFAULT 0.50;
UPDATE billing_plan SET included_storage_gb = 2 WHERE code = 'STARTER';
UPDATE billing_plan SET included_storage_gb = 10 WHERE code = 'BUSINESS';
UPDATE billing_plan SET included_storage_gb = 25 WHERE code = 'LENDER';
-- An organisation can be given a hard limit; uploads stop at it. Empty means no limit, and anything over the plan is billed.
ALTER TABLE tenant_subscription ADD storage_cap_gb DECIMAL(8,2) NULL;

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, 'PLT.STORAGE', 'File Storage', '/platform/storage', 11, UUID(), NOW(6) FROM system_module m WHERE m.code = 'PLT';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'SET.FILE', 'Documents', '/documents', s.sort_order + 1, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'SET.GENERAL';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('PLT.STORAGE','VIEW,EDIT'), ('SET.FILE','VIEW,CREATE,DELETE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- Anyone who can see sales, purchases or settings can see documents; whoever can create or edit those can upload; whoever can delete invoices or edit settings can delete.
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT DISTINCT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name IN ('AR.INVOICE.VIEW','AP.BILL.VIEW','SET.GENERAL.VIEW') JOIN permission n ON n.name = 'SET.FILE.VIEW' WHERE NOT rp.is_deleted;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT DISTINCT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name IN ('AR.INVOICE.CREATE','AP.BILL.CREATE','LON.CLIENT.EDIT','SET.GENERAL.EDIT') JOIN permission n ON n.name = 'SET.FILE.CREATE' WHERE NOT rp.is_deleted;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT DISTINCT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name IN ('AR.INVOICE.DELETE','SET.GENERAL.EDIT') JOIN permission n ON n.name = 'SET.FILE.DELETE' WHERE NOT rp.is_deleted;

-- Loan client documents move into the company's folders. Documents saved before this stay readable from the database.
ALTER TABLE loan_document MODIFY content MEDIUMBLOB NULL, ADD file_id BIGINT NULL;
