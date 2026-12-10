-- Restructured loans keep a higher risk grade for a while, partial write-offs, topping up (refinancing) a loan, credit insurance, group guarantee.
ALTER TABLE loan_limit ADD COLUMN restructure_floor_days INT NULL, ADD COLUMN restructure_probation_days INT NULL, ADD COLUMN group_block_days INT NULL;
ALTER TABLE loan_snapshot ADD COLUMN restructured TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE loan_writeoff DROP PRIMARY KEY, ADD COLUMN id BIGINT NOT NULL AUTO_INCREMENT FIRST, ADD PRIMARY KEY (id), ADD KEY ix_writeoff_app (application_id), ADD COLUMN partial TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE loan_product ADD COLUMN insurance_percent DECIMAL(7,3) NOT NULL DEFAULT 0;
ALTER TABLE loan_application ADD COLUMN insurance_percent DECIMAL(7,3) NOT NULL DEFAULT 0, ADD COLUMN insurance_amount DECIMAL(19,4) NOT NULL DEFAULT 0, ADD COLUMN refinanced_id BIGINT NULL;

CREATE TABLE loan_topup (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, new_application_id BIGINT NOT NULL, old_application_id BIGINT NOT NULL,
  settled DECIMAL(19,4) NOT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_topup (new_application_id)
);
CREATE TABLE loan_insurance_remittance (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL, remitted_on DATE NOT NULL, amount DECIMAL(19,4) NOT NULL,
  account_id BIGINT NOT NULL, reference VARCHAR(60), journal_id BIGINT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_remit (company_id, remitted_on)
);
CREATE TABLE loan_insurance_claim (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, application_id BIGINT NOT NULL, claimed_on DATE NOT NULL, amount DECIMAL(19,4) NOT NULL, base_amount DECIMAL(19,4) NOT NULL,
  status VARCHAR(8) NOT NULL, note VARCHAR(250), paid_on DATE NULL, paid_amount DECIMAL(19,4) NULL, journal_id BIGINT NULL, paid_journal_id BIGINT NULL,
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_claim (application_id)
);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('2260','Loan insurance payable','LIABILITY','2000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '2250') x)),
('1370','Insurance claims receivable','ASSET','1000',TRUE,'Current assets');
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t
JOIN account s ON s.code = CASE t.code WHEN '2260' THEN '2250' ELSE '1400' END AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code IN ('2260','1370') AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES ('LENDING_INSURANCE','Loan insurance payable','2260',41),('LENDING_CLAIMS','Insurance claims receivable','1370',42);
