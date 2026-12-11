-- Interest on client loans recognised as it is earned, not only when it is received.
-- The interest earned but not yet paid sits in an asset account, and is cleared as clients pay.
INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('1366','Interest receivable on client loans','ASSET','1000',TRUE,'Current assets');
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t
JOIN account s ON s.code = '1400' AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code = '1366' AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES ('LENDING_INT_RECEIVABLE','Interest receivable on client loans','1366',44);

-- Where each loan stands: interest earned and not yet received (and its value in the base currency), and all income recognised so far
ALTER TABLE loan_application ADD interest_receivable DECIMAL(19,4) NOT NULL DEFAULT 0, ADD interest_receivable_base DECIMAL(19,4) NOT NULL DEFAULT 0,
  ADD interest_income DECIMAL(19,4) NOT NULL DEFAULT 0;
-- An instalment of a rescheduled loan starts earning from the day of the reschedule, and interest carried into it was earned already
ALTER TABLE loan_schedule ADD accrues_from DATE NULL, ADD earned_upfront DECIMAL(19,4) NOT NULL DEFAULT 0;
-- What a repayment cleared from the receivable, so reversing the repayment can put it back
ALTER TABLE loan_repayment ADD accrual_cleared DECIMAL(19,4) NOT NULL DEFAULT 0, ADD accrual_cleared_base DECIMAL(19,4) NOT NULL DEFAULT 0,
  ADD accrual_written_back DECIMAL(19,4) NOT NULL DEFAULT 0, ADD accrual_written_back_base DECIMAL(19,4) NOT NULL DEFAULT 0;

CREATE TABLE loan_accrual_run (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL, run_date DATE NOT NULL,
  loans INT NOT NULL, amount DECIMAL(19,4) NOT NULL, journal_id BIGINT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  KEY ix_accrual_run (company_id, run_date)
);

INSERT INTO setting_definition (setting_key, group_name, label, value_type, default_value, sort_order, options, help) VALUES
('lending.stopAccrualDays','Lending','Stop accruing interest on loans this many days behind (0 = never)','NUMBER','90',30,NULL,
 'Interest already accrued stays on the books; no more is added while the loan is this late');
