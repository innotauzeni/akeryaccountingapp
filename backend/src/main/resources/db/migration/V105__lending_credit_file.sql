-- Lending, the full credit file: names, next of kin, guarantor checks, collateral with discounts, the 5 Cs appraisal, the loan agreement and
-- signing before payout, and repayments received ahead of their due date.

-- ---- clients: first, middle and last name and a nickname
ALTER TABLE loan_client ADD COLUMN first_name VARCHAR(80) NULL, ADD COLUMN middle_name VARCHAR(80) NULL, ADD COLUMN last_name VARCHAR(80) NULL, ADD COLUMN nickname VARCHAR(80) NULL;
UPDATE loan_client SET first_name = SUBSTRING_INDEX(full_name, ' ', 1),
  last_name = NULLIF(TRIM(SUBSTR(full_name, LENGTH(SUBSTRING_INDEX(full_name, ' ', 1)) + 2)), '') WHERE first_name IS NULL;

CREATE TABLE loan_next_of_kin (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, client_id BIGINT NOT NULL, first_name VARCHAR(80) NOT NULL, surname VARCHAR(80) NOT NULL, address VARCHAR(250) NULL, phone VARCHAR(30) NULL,
    national_id VARCHAR(40) NULL, relationship VARCHAR(60) NULL, FOREIGN KEY (client_id) REFERENCES loan_client(id)
);

-- ---- guarantors: first name and surname, and a check that the details are true
ALTER TABLE loan_guarantor ADD COLUMN first_name VARCHAR(80) NULL, ADD COLUMN surname VARCHAR(80) NULL, ADD COLUMN verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN verified_by VARCHAR(190) NULL, ADD COLUMN verified_on DATE NULL, ADD COLUMN verify_method VARCHAR(60) NULL, ADD COLUMN verify_note VARCHAR(250) NULL;
UPDATE loan_guarantor SET first_name = SUBSTRING_INDEX(full_name, ' ', 1),
  surname = NULLIF(TRIM(SUBSTR(full_name, LENGTH(SUBSTRING_INDEX(full_name, ' ', 1)) + 2)), '') WHERE first_name IS NULL;

-- ---- collateral: valued with a discount, so that what could be recovered by selling it is known
ALTER TABLE loan_collateral ADD COLUMN discount_pct DECIMAL(7,3) NOT NULL DEFAULT 0, ADD COLUMN owner_name VARCHAR(150) NULL, ADD COLUMN condition_note VARCHAR(200) NULL,
  ADD COLUMN valued_on DATE NULL, ADD COLUMN valued_by VARCHAR(190) NULL;
CREATE TABLE loan_collateral_type (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(60) NOT NULL, discount_pct DECIMAL(7,3) NOT NULL DEFAULT 0,
    notes VARCHAR(200) NULL, sort_order INT NOT NULL DEFAULT 100, active BOOLEAN NOT NULL DEFAULT TRUE, UNIQUE KEY uq_loan_col_type (company_id, name)
);
CREATE TABLE loan_pledge (application_id BIGINT NOT NULL, collateral_id BIGINT NOT NULL, PRIMARY KEY (application_id, collateral_id));

-- ---- products: cover wanted, what to do with money paid early, the charge for it, and whether the agreement must be signed before payout
ALTER TABLE loan_product ADD COLUMN min_cover_pct DECIMAL(7,3) NOT NULL DEFAULT 0, ADD COLUMN advance_policy VARCHAR(10) NOT NULL DEFAULT 'APPLY',
  ADD COLUMN early_fee_pct DECIMAL(7,3) NOT NULL DEFAULT 0, ADD COLUMN require_agreement BOOLEAN NOT NULL DEFAULT FALSE;

-- ---- the credit appraisal: the 5 Cs, and who prepared, visited and recommended
CREATE TABLE loan_scorecard (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, criterion VARCHAR(20) NOT NULL, name VARCHAR(60) NOT NULL, weight DECIMAL(7,3) NOT NULL,
    sort_order INT NOT NULL DEFAULT 100, UNIQUE KEY uq_loan_scorecard (company_id, criterion)
);
CREATE TABLE loan_grade (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, min_score DECIMAL(6,2) NOT NULL, grade VARCHAR(10) NOT NULL, risk VARCHAR(40) NOT NULL,
    decision VARCHAR(10) NOT NULL DEFAULT 'CONSIDER', UNIQUE KEY uq_loan_grade (company_id, min_score)
);
CREATE TABLE loan_appraisal (
    application_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
    business_type VARCHAR(150) NULL, years_in_business DECIMAL(5,1) NULL, monthly_sales DECIMAL(19,4) NOT NULL DEFAULT 0, purchases DECIMAL(19,4) NOT NULL DEFAULT 0,
    operating_costs DECIMAL(19,4) NOT NULL DEFAULT 0, other_income DECIMAL(19,4) NOT NULL DEFAULT 0, household_expenses DECIMAL(19,4) NOT NULL DEFAULT 0, other_instalments DECIMAL(19,4) NOT NULL DEFAULT 0,
    capacity_note VARCHAR(800) NULL, bureau_report VARCHAR(300) NULL, credit_register VARCHAR(300) NULL, trade_references VARCHAR(500) NULL, character_note VARCHAR(800) NULL,
    competition_note VARCHAR(600) NULL, suppliers_note VARCHAR(600) NULL, location_note VARCHAR(600) NULL, skills_note VARCHAR(600) NULL, conditions_note VARCHAR(800) NULL,
    total_assets DECIMAL(19,4) NOT NULL DEFAULT 0, total_liabilities DECIMAL(19,4) NOT NULL DEFAULT 0, capital_note VARCHAR(800) NULL, collateral_note VARCHAR(800) NULL,
    s_capacity DECIMAL(6,2) NULL, s_character DECIMAL(6,2) NULL, s_conditions DECIMAL(6,2) NULL, s_capital DECIMAL(6,2) NULL, s_collateral DECIMAL(6,2) NULL,
    weighted_score DECIMAL(6,2) NULL, grade VARCHAR(10) NULL, risk VARCHAR(40) NULL, decision VARCHAR(10) NULL,
    recommended_amount DECIMAL(19,4) NULL, recommended_tenor INT NULL, recommendation VARCHAR(1000) NULL,
    prepared_by VARCHAR(190) NULL, prepared_on DATE NULL, recommended_by VARCHAR(190) NULL, recommended_on DATE NULL,
    visited_on DATE NULL, business_verified BOOLEAN NOT NULL DEFAULT FALSE, home_verified BOOLEAN NOT NULL DEFAULT FALSE, field_note VARCHAR(1000) NULL, location_gps VARCHAR(60) NULL
);

-- ---- who is the field officer, and the channel the client asked to be paid through
ALTER TABLE loan_application ADD COLUMN field_officer_id BIGINT NULL, ADD COLUMN payout_method_id BIGINT NULL, ADD COLUMN payout_details VARCHAR(300) NULL;

-- ---- the loan agreement: made, sent, signed
CREATE TABLE loan_agreement (
    application_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, number VARCHAR(40) NOT NULL, status VARCHAR(10) NOT NULL DEFAULT 'SENT',
    sent_on DATE NULL, sent_via VARCHAR(40) NULL, sent_by VARCHAR(190) NULL, signed_on DATE NULL, signed_by VARCHAR(150) NULL, witness VARCHAR(150) NULL, signed_note VARCHAR(300) NULL,
    recorded_by VARCHAR(190) NULL, file_id BIGINT NULL
);
CREATE TABLE loan_agreement_text (company_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, body MEDIUMTEXT NOT NULL, updated_by VARCHAR(190) NULL, updated_at DATETIME(6) NULL);

-- ---- money received before it is due: held until the due date, then moved onto the loan
CREATE TABLE loan_advance (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, application_id BIGINT NOT NULL, received_on DATE NOT NULL, received DECIMAL(19,4) NOT NULL, fee DECIMAL(19,4) NOT NULL DEFAULT 0,
    held DECIMAL(19,4) NOT NULL, released DECIMAL(19,4) NOT NULL DEFAULT 0, status VARCHAR(10) NOT NULL DEFAULT 'HELD', receipt_number VARCHAR(40) NULL, reference VARCHAR(60) NULL,
    source_account_id BIGINT NULL, payment_method VARCHAR(60) NULL, journal_id BIGINT NULL, rate DECIMAL(19,10) NOT NULL DEFAULT 1, created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
    KEY ix_loan_advance (application_id, status)
);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('2320','Loan repayments received in advance','LIABILITY','2000',1,NULL), ('4876','Early payment charges','INCOME','4000',1,NULL);
INSERT INTO posting_key (code, name, default_account_code, sort_order) VALUES
('LENDING_ADVANCES','Loan repayments received in advance','2320',82), ('LENDING_EARLY_FEES','Early payment charges','4876',83);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'LON.ADVANCE' code, 'Advance Payments' name, '/lending/advances' route, 12 ord UNION ALL SELECT 'LON.COLTYPE','Collateral Types and Discounts','/m/loan-collateral-types',13
      UNION ALL SELECT 'LON.SCORE','Credit Scorecard','/m/loan-scorecard',14 UNION ALL SELECT 'LON.GRADE','Credit Grades','/m/loan-grades',15
      UNION ALL SELECT 'LON.WORDING','Loan Agreement Wording','/lending/agreement-wording',16) x
WHERE m.code = 'LON';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('LON.ADVANCE','VIEW,CREATE'),('LON.COLTYPE','VIEW,CREATE,EDIT'),('LON.SCORE','VIEW,EDIT'),('LON.GRADE','VIEW,CREATE,EDIT'),('LON.WORDING','VIEW,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id WHERE o.name = 'SEC.ROLE.CREATE' AND NOT rp.is_deleted) r
JOIN permission n ON n.name IN ('LON.ADVANCE.VIEW','LON.ADVANCE.CREATE','LON.COLTYPE.VIEW','LON.COLTYPE.CREATE','LON.COLTYPE.EDIT','LON.SCORE.VIEW','LON.SCORE.EDIT','LON.GRADE.VIEW','LON.GRADE.CREATE','LON.GRADE.EDIT','LON.WORDING.VIEW','LON.WORDING.EDIT');
