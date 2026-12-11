-- PAYE processing: benefit rates, and a PAYE record for each employee for each month.
-- Tax bands, AIDS levy and the NSSA rate and ceiling stay in payroll_table, which this reuses.
CREATE TABLE paye_setting (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, currency_code CHAR(3) NOT NULL,
  bonus_exempt DECIMAL(19,4) NOT NULL DEFAULT 0, airtime_pct DECIMAL(9,4) NOT NULL DEFAULT 100, furniture_pct DECIMAL(9,4) NOT NULL DEFAULT 0,
  loan_rate_pct DECIMAL(9,4) NOT NULL DEFAULT 0, deduction_cap DECIMAL(19,4) NOT NULL DEFAULT 0,
  credit_elderly DECIMAL(19,4) NOT NULL DEFAULT 0, credit_blind DECIMAL(19,4) NOT NULL DEFAULT 0,
  credit_physical DECIMAL(19,4) NOT NULL DEFAULT 0, credit_mental DECIMAL(19,4) NOT NULL DEFAULT 0,
  confirmed_by VARCHAR(190), confirmed_at DATETIME(6), UNIQUE KEY uq_paye_setting (company_id, currency_code)
);
CREATE TABLE paye_vehicle_rate (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, currency_code CHAR(3) NOT NULL,
  engine_from INT NOT NULL, benefit DECIMAL(19,4) NOT NULL, UNIQUE KEY uq_paye_vehicle (company_id, currency_code, engine_from)
);
CREATE TABLE paye_libor_rate (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, term_months INT NOT NULL,
  rate_pct DECIMAL(9,4) NOT NULL, UNIQUE KEY uq_paye_libor (company_id, term_months)
);
CREATE TABLE paye_record (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, employee_id BIGINT NOT NULL,
  period CHAR(7) NOT NULL, pay_date DATE NOT NULL, currency_code CHAR(3) NOT NULL,
  salary DECIMAL(19,4) NOT NULL DEFAULT 0, bonus DECIMAL(19,4) NOT NULL DEFAULT 0, accommodation DECIMAL(19,4) NOT NULL DEFAULT 0,
  vehicle_engine INT NOT NULL DEFAULT 0, furniture DECIMAL(19,4) NOT NULL DEFAULT 0, school_fees DECIMAL(19,4) NOT NULL DEFAULT 0,
  loan DECIMAL(19,4) NOT NULL DEFAULT 0, loan_purpose VARCHAR(20), loan_interest_pct DECIMAL(9,4) NOT NULL DEFAULT 0,
  loan_period INT NOT NULL DEFAULT 0, loan_days INT NOT NULL DEFAULT 0, passage DECIMAL(19,4) NOT NULL DEFAULT 0,
  leave_pay DECIMAL(19,4) NOT NULL DEFAULT 0, overtime DECIMAL(19,4) NOT NULL DEFAULT 0, airtime DECIMAL(19,4) NOT NULL DEFAULT 0,
  other_benefit DECIMAL(19,4) NOT NULL DEFAULT 0,
  pension DECIMAL(19,4) NOT NULL DEFAULT 0, arrears_contribution DECIMAL(19,4) NOT NULL DEFAULT 0, retirement_annuity DECIMAL(19,4) NOT NULL DEFAULT 0,
  professional_subs DECIMAL(19,4) NOT NULL DEFAULT 0, trade_associations DECIMAL(19,4) NOT NULL DEFAULT 0, employment_council DECIMAL(19,4) NOT NULL DEFAULT 0,
  nssa_applies BOOLEAN NOT NULL DEFAULT TRUE,
  elderly BOOLEAN NOT NULL DEFAULT FALSE, blind BOOLEAN NOT NULL DEFAULT FALSE, physical BOOLEAN NOT NULL DEFAULT FALSE, mental BOOLEAN NOT NULL DEFAULT FALSE,
  medical_expenses DECIMAL(19,4) NOT NULL DEFAULT 0, invalid_appliances DECIMAL(19,4) NOT NULL DEFAULT 0, medical_aid DECIMAL(19,4) NOT NULL DEFAULT 0,
  usd_proportion DECIMAL(9,4) NOT NULL DEFAULT 100, interbank_rate DECIMAL(19,8) NOT NULL DEFAULT 1,
  -- what the calculation worked out
  gross_income DECIMAL(19,4) NOT NULL, deductions DECIMAL(19,4) NOT NULL, nssa_amount DECIMAL(19,4) NOT NULL, taxable_income DECIMAL(19,4) NOT NULL,
  income_tax DECIMAL(19,4) NOT NULL, credits DECIMAL(19,4) NOT NULL, aids_levy DECIMAL(19,4) NOT NULL, total_tax DECIMAL(19,4) NOT NULL,
  bracket VARCHAR(60), created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_paye_record (employee_id, period), KEY ix_paye_period (company_id, period)
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'PAY.PAYE', 'PAYE Processing', '/payroll/paye', s.sort_order + 1, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'PAY.RUN';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('PAY.PAYE','VIEW,CREATE,DELETE,EXPORT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- whoever could view / create / delete pay runs gets the same on PAYE processing; export follows view
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'PAY.RUN.VIEW' JOIN permission n ON n.name IN ('PAY.PAYE.VIEW','PAY.PAYE.EXPORT') WHERE NOT rp.is_deleted;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'PAY.RUN.CREATE' JOIN permission n ON n.name = 'PAY.PAYE.CREATE' WHERE NOT rp.is_deleted;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'PAY.RUN.DELETE' JOIN permission n ON n.name = 'PAY.PAYE.DELETE' WHERE NOT rp.is_deleted;
