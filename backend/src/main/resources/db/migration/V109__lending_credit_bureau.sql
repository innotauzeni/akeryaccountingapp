-- Credit bureaus (FCB, XDS, Ndasenda and the like): what a client owes other lenders must be known before lending.
CREATE TABLE loan_bureau (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(80) NOT NULL, kind VARCHAR(6) NOT NULL DEFAULT 'MANUAL',
    url VARCHAR(300) NULL, http_method VARCHAR(4) NOT NULL DEFAULT 'POST', auth_header VARCHAR(60) NULL, auth_cipher VARCHAR(900) NULL, body_template VARCHAR(1500) NULL, map_json VARCHAR(1500) NULL,
    sort_order INT NOT NULL DEFAULT 100, active BOOLEAN NOT NULL DEFAULT TRUE, UNIQUE KEY uq_loan_bureau (company_id, name)
);
CREATE TABLE loan_bureau_check (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, client_id BIGINT NOT NULL, bureau_id BIGINT NULL, bureau_name VARCHAR(80) NOT NULL, national_id VARCHAR(40) NOT NULL,
    source VARCHAR(6) NOT NULL, checked_on DATE NOT NULL, checked_by VARCHAR(190) NULL, active_loans INT NOT NULL DEFAULT 0, outstanding DECIMAL(19,4) NOT NULL DEFAULT 0, arrears DECIMAL(19,4) NOT NULL DEFAULT 0,
    worst_status VARCHAR(60) NULL, score INT NULL, summary VARCHAR(1000) NULL, reference VARCHAR(80) NULL, raw_response MEDIUMTEXT NULL, created_at DATETIME(6) NOT NULL, KEY ix_bureau_check (client_id, checked_on)
);
ALTER TABLE loan_product ADD COLUMN require_bureau_check BOOLEAN NOT NULL DEFAULT FALSE, ADD COLUMN max_other_loans INT NOT NULL DEFAULT 0;

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, 'LON.BUREAU', 'Credit Bureaus', '/m/loan-bureaus', 21, UUID(), NOW(6) FROM system_module m WHERE m.code = 'LON';
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM sub_module s JOIN system_action a ON a.code IN ('VIEW','CREATE','EDIT') JOIN system_module m ON m.id = s.module_id WHERE s.code = 'LON.BUREAU';
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id WHERE o.name = 'SEC.ROLE.CREATE' AND NOT rp.is_deleted) r
JOIN permission n ON n.name IN ('LON.BUREAU.VIEW','LON.BUREAU.CREATE','LON.BUREAU.EDIT');
