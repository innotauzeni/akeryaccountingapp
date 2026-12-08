-- Published figures offered as a starting point. A company copies them, checks them and confirms before any pay run.
CREATE TABLE payroll_template (
  currency_code CHAR(3) PRIMARY KEY, name VARCHAR(100) NOT NULL, aids_levy DECIMAL(9,4) NOT NULL,
  nssa_employee DECIMAL(9,4) NOT NULL, nssa_employer DECIMAL(9,4) NOT NULL, nssa_ceiling DECIMAL(19,4) NULL,
  training_levy DECIMAL(9,4) NOT NULL, bands VARCHAR(500) NOT NULL, source VARCHAR(400) NOT NULL
);
-- bands are monthly: lower limit:rate%:amount deducted
INSERT INTO payroll_template VALUES
('USD','Zimbabwe USD, January to December 2025', 3, 4.5, 4.5, 700, 1,
 '0:0:0,100:20:20,300:25:35,1000:30:85,2000:35:185,3000:40:335',
 'PAYE bands and AIDS levy: ZIMRA 2025 foreign currency tables. NOT from an official page, please check: NSSA 4.5% each, ceiling 700, ZIMDEF 1%.'),
('ZWG','Zimbabwe ZWG, January to December 2025', 3, 4.5, 4.5, NULL, 1,
 '0:0:0,2800:20:560,8400:25:980,28000:30:2380,56000:35:5180,84000:40:9380',
 'PAYE bands and AIDS levy: ZIMRA 2025 ZWG tables. NOT from an official page, please check: NSSA 4.5% each, ZIMDEF 1%. Enter the current ZWG NSSA ceiling.');

CREATE TABLE payroll_table (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, currency_code CHAR(3) NOT NULL,
  name VARCHAR(100) NOT NULL, aids_levy DECIMAL(9,4) NOT NULL, nssa_employee DECIMAL(9,4) NOT NULL, nssa_employer DECIMAL(9,4) NOT NULL,
  nssa_ceiling DECIMAL(19,4) NULL, training_levy DECIMAL(9,4) NOT NULL, bands VARCHAR(500) NOT NULL,
  confirmed_by VARCHAR(190) NULL, confirmed_at DATETIME(6) NULL, UNIQUE KEY uk_payroll_table (company_id, currency_code)
);
CREATE TABLE employee (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  code VARCHAR(30) NOT NULL, full_name VARCHAR(150) NOT NULL, national_id VARCHAR(40), nssa_number VARCHAR(40), job_title VARCHAR(100),
  cost_centre_id BIGINT NULL, currency_code CHAR(3) NOT NULL, basic_salary DECIMAL(19,4) NOT NULL, tax_credit DECIMAL(19,4) NOT NULL DEFAULT 0,
  bank_name VARCHAR(100), bank_account VARCHAR(40), email VARCHAR(190), start_date DATE NOT NULL, end_date DATE NULL,
  UNIQUE KEY uk_employee (company_id, code)
);
CREATE TABLE pay_item (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(100) NOT NULL,
  kind VARCHAR(9) NOT NULL, taxable BOOLEAN NOT NULL, pensionable BOOLEAN NOT NULL, UNIQUE KEY uk_pay_item (company_id, name)
);
CREATE TABLE employee_item (
  employee_id BIGINT NOT NULL, item_id BIGINT NOT NULL, amount DECIMAL(19,4) NOT NULL, PRIMARY KEY (employee_id, item_id),
  FOREIGN KEY (employee_id) REFERENCES employee(id), FOREIGN KEY (item_id) REFERENCES pay_item(id)
);
CREATE TABLE pay_run (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  number VARCHAR(60) NOT NULL, period_month CHAR(7) NOT NULL, pay_date DATE NOT NULL, currency_code CHAR(3) NOT NULL,
  gross DECIMAL(19,4) NOT NULL DEFAULT 0, net DECIMAL(19,4) NOT NULL DEFAULT 0, paye DECIMAL(19,4) NOT NULL DEFAULT 0,
  employer_cost DECIMAL(19,4) NOT NULL DEFAULT 0, status VARCHAR(10) NOT NULL, journal_id BIGINT NULL, payment_journal_id BIGINT NULL,
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_pay_run (company_id, period_month),
  FOREIGN KEY (journal_id) REFERENCES journal(id), FOREIGN KEY (payment_journal_id) REFERENCES journal(id)
);
CREATE TABLE payslip (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, run_id BIGINT NOT NULL, employee_id BIGINT NOT NULL, cost_centre_id BIGINT NULL,
  gross DECIMAL(19,4) NOT NULL, taxable DECIMAL(19,4) NOT NULL, nssa_employee DECIMAL(19,4) NOT NULL, paye DECIMAL(19,4) NOT NULL,
  aids_levy DECIMAL(19,4) NOT NULL, other_deductions DECIMAL(19,4) NOT NULL, net DECIMAL(19,4) NOT NULL,
  nssa_employer DECIMAL(19,4) NOT NULL, training_levy DECIMAL(19,4) NOT NULL,
  UNIQUE KEY uk_payslip (run_id, employee_id), FOREIGN KEY (run_id) REFERENCES pay_run(id), FOREIGN KEY (employee_id) REFERENCES employee(id)
);
CREATE TABLE payslip_line (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, payslip_id BIGINT NOT NULL, name VARCHAR(100) NOT NULL, kind VARCHAR(9) NOT NULL,
  taxable BOOLEAN NOT NULL, pensionable BOOLEAN NOT NULL, amount DECIMAL(19,4) NOT NULL, FOREIGN KEY (payslip_id) REFERENCES payslip(id)
);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('2410','Net salaries payable','LIABILITY','2000',TRUE,'Current liabilities'),
('2420','PAYE and AIDS levy payable','LIABILITY','2000',TRUE,'Current liabilities'),
('2430','NSSA payable','LIABILITY','2000',TRUE,'Current liabilities'),
('2440','Training levy payable','LIABILITY','2000',TRUE,'Current liabilities'),
('6110','Employer payroll contributions','EXPENSE','6000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '6100') x));
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t
JOIN account s ON s.code = CASE t.code WHEN '6110' THEN '6100' ELSE '2400' END AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code IN ('2410','2420','2430','2440','6110') AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES
('SALARIES','Salaries and wages','6100',31),('PAYROLL_EMPLOYER','Employer payroll contributions','6110',32),
('NET_PAY','Net salaries payable','2410',33),('PAYE_PAYABLE','PAYE and AIDS levy payable','2420',34),
('NSSA_PAYABLE','NSSA payable','2430',35),('TRAINING_PAYABLE','Training levy payable','2440',36),('PAY_DEDUCTIONS','Other salary deductions payable','2400',37);

INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES
('PAYROLL','Pay run','PAY/{YYYY}/{SEQ:4}','YEAR','PAY.RUN.APPROVE','/payroll/runs'),
('EMPLOYEE','Employee code','EMP{SEQ:4}','NEVER',NULL,NULL);

INSERT INTO system_module (section_id, code, name, icon, sort_order, uuid, created_at)
SELECT id, 'PAY', 'Payroll', 'users', 6, UUID(), NOW(6) FROM section_module WHERE code = 'FINANCE';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'PAY.RUN' code,'Pay Runs' name,'/payroll/runs' route,1 ord
      UNION ALL SELECT 'PAY.EMPLOYEE','Employees','/payroll/employees',2
      UNION ALL SELECT 'PAY.SETUP','Tax Tables & Pay Items','/payroll/setup',3) x ON m.code = 'PAY';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('PAY.RUN','VIEW,CREATE,DELETE,SUBMIT,APPROVE,POST,REVERSE'),('PAY.EMPLOYEE','VIEW,CREATE,EDIT'),('PAY.SETUP','VIEW,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
