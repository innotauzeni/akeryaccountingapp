-- The 5 Cs appraisal is worked as a sheet of criteria: each is rated 1 to 5 against three descriptions (strong, meets, weak), weighted inside its C.
-- Some ratings are worked out from the figures (coverage of the instalment, return on the loan, loan against capital, cover by security).
CREATE TABLE loan_criterion (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, section VARCHAR(20) NOT NULL, code VARCHAR(10) NOT NULL, heading VARCHAR(80) NULL,
    question VARCHAR(500) NOT NULL, strong_text VARCHAR(700) NULL, meets_text VARCHAR(700) NULL, weak_text VARCHAR(700) NULL, weight DECIMAL(7,3) NOT NULL DEFAULT 0,
    auto_rule VARCHAR(20) NULL, sort_order INT NOT NULL DEFAULT 100, active BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE KEY uq_loan_criterion (company_id, section, code)
);
CREATE TABLE loan_rating (
    application_id BIGINT NOT NULL, criterion_id BIGINT NOT NULL, tenant_id BIGINT NOT NULL, rating TINYINT NOT NULL, note VARCHAR(300) NULL, PRIMARY KEY (application_id, criterion_id)
);

-- the rest of the sheet: visits, balance sheet, the guarantor's income, and the contacts called
ALTER TABLE loan_appraisal
    ADD COLUMN months_assessed VARCHAR(100) NULL, ADD COLUMN business_visit_on DATE NULL, ADD COLUMN home_visit_on DATE NULL, ADD COLUMN competitive_advantage VARCHAR(500) NULL,
    ADD COLUMN bs_cash DECIMAL(19,4) NOT NULL DEFAULT 0, ADD COLUMN bs_bank DECIMAL(19,4) NOT NULL DEFAULT 0, ADD COLUMN bs_business_debtors DECIMAL(19,4) NOT NULL DEFAULT 0,
    ADD COLUMN bs_other_debtors DECIMAL(19,4) NOT NULL DEFAULT 0, ADD COLUMN bs_stock DECIMAL(19,4) NOT NULL DEFAULT 0, ADD COLUMN bs_business_fixed DECIMAL(19,4) NOT NULL DEFAULT 0,
    ADD COLUMN bs_household_fixed DECIMAL(19,4) NOT NULL DEFAULT 0, ADD COLUMN bs_business_creditors DECIMAL(19,4) NOT NULL DEFAULT 0, ADD COLUMN bs_other_creditors DECIMAL(19,4) NOT NULL DEFAULT 0,
    ADD COLUMN bs_long_term DECIMAL(19,4) NOT NULL DEFAULT 0, ADD COLUMN guarantor_income DECIMAL(19,4) NOT NULL DEFAULT 0, ADD COLUMN guarantor_debt DECIMAL(19,4) NOT NULL DEFAULT 0,
    ADD COLUMN rejected_guarantors VARCHAR(300) NULL, ADD COLUMN referred_by VARCHAR(150) NULL, ADD COLUMN last_landlord VARCHAR(300) NULL, ADD COLUMN last_supplier VARCHAR(300) NULL,
    ADD COLUMN references_called VARCHAR(1000) NULL;

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, 'LON.CRITERIA', 'Appraisal Criteria', '/m/loan-criteria', 17, UUID(), NOW(6) FROM system_module m WHERE m.code = 'LON';
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM sub_module s JOIN system_action a ON a.code IN ('VIEW','CREATE','EDIT','DELETE') JOIN system_module m ON m.id = s.module_id WHERE s.code = 'LON.CRITERIA';
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id WHERE o.name = 'SEC.ROLE.CREATE' AND NOT rp.is_deleted) r
JOIN permission n ON n.name IN ('LON.CRITERIA.VIEW','LON.CRITERIA.CREATE','LON.CRITERIA.EDIT','LON.CRITERIA.DELETE');
