-- The simple loan screen is for the business's own borrowing; lending to clients has its own module.
UPDATE sub_module SET name = 'Company Loans' WHERE code = 'FIN.LOAN';
UPDATE permission SET display_name = REPLACE(display_name, ' Loans', ' Company Loans') WHERE name LIKE 'FIN.LOAN.%';

CREATE TABLE loan_client (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  code VARCHAR(30) NOT NULL, full_name VARCHAR(150) NOT NULL, phone VARCHAR(30), email VARCHAR(190), address VARCHAR(250),
  city VARCHAR(80), country VARCHAR(80), national_id VARCHAR(40), date_of_birth DATE, employer VARCHAR(150),
  monthly_income DECIMAL(19,4), next_of_kin VARCHAR(200), status VARCHAR(10) NOT NULL, status_note VARCHAR(250),
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uk_loan_client (company_id, code), KEY ix_loan_client_id (company_id, national_id)
);
CREATE TABLE loan_guarantor (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, client_id BIGINT NOT NULL, full_name VARCHAR(150) NOT NULL, national_id VARCHAR(40),
  phone VARCHAR(30), address VARCHAR(250), relationship VARCHAR(60), FOREIGN KEY (client_id) REFERENCES loan_client(id)
);
CREATE TABLE loan_collateral (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, client_id BIGINT NOT NULL, collateral_type VARCHAR(60) NOT NULL, description VARCHAR(250) NOT NULL,
  reference VARCHAR(80), value DECIMAL(19,4) NOT NULL, currency_code CHAR(3) NOT NULL, FOREIGN KEY (client_id) REFERENCES loan_client(id)
);
CREATE TABLE loan_document (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, client_id BIGINT NOT NULL, document_type VARCHAR(60) NOT NULL, file_name VARCHAR(200) NOT NULL,
  content_type VARCHAR(40) NOT NULL, size_bytes INT NOT NULL, content MEDIUMBLOB NOT NULL,
  uploaded_by VARCHAR(190), uploaded_at DATETIME(6) NOT NULL, FOREIGN KEY (client_id) REFERENCES loan_client(id)
);

CREATE TABLE loan_product (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(100) NOT NULL,
  currency_code CHAR(3) NOT NULL, min_amount DECIMAL(19,4) NULL, max_amount DECIMAL(19,4) NULL,
  fee_type VARCHAR(8) NOT NULL, fee_value DECIMAL(19,4) NOT NULL, interest_rate DECIMAL(9,4) NOT NULL, rate_frequency VARCHAR(10) NOT NULL,
  method VARCHAR(8) NOT NULL, repayment_frequency VARCHAR(11) NOT NULL, instalments INT NOT NULL,
  penalty_type VARCHAR(8) NOT NULL, penalty_rate DECIMAL(19,4) NOT NULL, penalty_base VARCHAR(20) NOT NULL,
  penalty_frequency VARCHAR(8) NOT NULL, grace_days INT NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uk_loan_product (company_id, name)
);

-- An application becomes the loan account once the money is paid out.
CREATE TABLE loan_application (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  number VARCHAR(60) NOT NULL, client_id BIGINT NOT NULL, product_id BIGINT NOT NULL, currency_code CHAR(3) NOT NULL,
  amount DECIMAL(19,4) NOT NULL, purpose VARCHAR(250), notes VARCHAR(500),
  fee_type VARCHAR(8) NOT NULL, fee_value DECIMAL(19,4) NOT NULL, fee_amount DECIMAL(19,4) NOT NULL,
  interest_rate DECIMAL(9,4) NOT NULL, rate_frequency VARCHAR(10) NOT NULL, method VARCHAR(8) NOT NULL,
  repayment_frequency VARCHAR(11) NOT NULL, instalments INT NOT NULL, first_due_date DATE NOT NULL,
  penalty_type VARCHAR(8) NOT NULL, penalty_rate DECIMAL(19,4) NOT NULL, penalty_base VARCHAR(20) NOT NULL,
  penalty_frequency VARCHAR(8) NOT NULL, grace_days INT NOT NULL,
  status VARCHAR(10) NOT NULL, decision_note VARCHAR(250),
  disbursed_date DATE NULL, account_id BIGINT NULL, portfolio_account_id BIGINT NULL, exchange_rate DECIMAL(19,10) NULL,
  base_outstanding DECIMAL(19,4) NOT NULL DEFAULT 0, journal_id BIGINT NULL,
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  KEY ix_application (company_id, status), FOREIGN KEY (client_id) REFERENCES loan_client(id),
  FOREIGN KEY (product_id) REFERENCES loan_product(id), FOREIGN KEY (journal_id) REFERENCES journal(id)
);
CREATE TABLE loan_schedule (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, application_id BIGINT NOT NULL, instalment_no INT NOT NULL, due_date DATE NOT NULL,
  principal DECIMAL(19,4) NOT NULL, interest DECIMAL(19,4) NOT NULL,
  principal_paid DECIMAL(19,4) NOT NULL DEFAULT 0, interest_paid DECIMAL(19,4) NOT NULL DEFAULT 0, interest_waived DECIMAL(19,4) NOT NULL DEFAULT 0,
  penalty_charged DECIMAL(19,4) NOT NULL DEFAULT 0, penalty_paid DECIMAL(19,4) NOT NULL DEFAULT 0, penalty_periods INT NOT NULL DEFAULT 0,
  UNIQUE KEY uk_loan_schedule (application_id, instalment_no), FOREIGN KEY (application_id) REFERENCES loan_application(id)
);
CREATE TABLE loan_repayment (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, application_id BIGINT NOT NULL, receipt_number VARCHAR(60) NOT NULL,
  paid_date DATE NOT NULL, amount DECIMAL(19,4) NOT NULL, principal DECIMAL(19,4) NOT NULL, interest DECIMAL(19,4) NOT NULL,
  penalty DECIMAL(19,4) NOT NULL, base_principal DECIMAL(19,4) NOT NULL, account_id BIGINT NOT NULL, reference VARCHAR(60),
  status VARCHAR(10) NOT NULL, journal_id BIGINT NOT NULL, before_state JSON NOT NULL,
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  KEY ix_repayment (application_id), FOREIGN KEY (application_id) REFERENCES loan_application(id), FOREIGN KEY (journal_id) REFERENCES journal(id)
);

CREATE TABLE loan_calendar (company_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, saturday_working BOOLEAN NOT NULL, sunday_working BOOLEAN NOT NULL);
CREATE TABLE loan_holiday (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, holiday DATE NOT NULL, name VARCHAR(100) NOT NULL,
  UNIQUE KEY uk_holiday (company_id, holiday)
);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('1360','Loan portfolio (clients)','ASSET','1000',TRUE,'Current assets'),
('4860','Loan fee income','INCOME','4000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '4900') x)),
('4870','Loan penalty income','INCOME','4000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '4900') x));
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t
JOIN account s ON s.code = CASE t.code WHEN '1360' THEN '1400' ELSE '4900' END AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code IN ('1360','4860','4870') AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES
('LENDING_PORTFOLIO','Loans to clients (portfolio)','1360',19),('LENDING_FEES','Loan processing fees','4860',20),
('LENDING_PENALTIES','Loan penalties','4870',21),('LENDING_INTEREST','Interest earned on client loans','4850',22);

INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES
('LOAN_CLIENT','Loan client code','LC{SEQ:5}','NEVER',NULL,NULL),
('LOAN_APPLICATION','Loan application','LA/{BRANCH}/{YYYY}/{SEQ:5}','YEAR','LON.APPLICATION.APPROVE','/lending/applications'),
('LOAN_RECEIPT','Loan repayment receipt','LR/{BRANCH}/{YYYY}/{SEQ:5}','YEAR',NULL,NULL);

INSERT INTO system_module (section_id, code, name, icon, sort_order, uuid, created_at)
SELECT id, 'LON', 'Loan Management', 'cash', 6, UUID(), NOW(6) FROM section_module WHERE code = 'FINANCE';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'LON.CLIENT' code,'Client Onboarding' name,'/lending/clients' route,1 ord
      UNION ALL SELECT 'LON.APPLICATION','Applications','/lending/applications',2
      UNION ALL SELECT 'LON.DISBURSE','Disbursements','/lending/disbursements',3
      UNION ALL SELECT 'LON.REPAYMENT','Repayments','/lending/repayments',4
      UNION ALL SELECT 'LON.PORTFOLIO','Portfolio & Arrears','/lending/portfolio',5
      UNION ALL SELECT 'LON.PRODUCT','Loan Products','/m/loan-products',6
      UNION ALL SELECT 'LON.CALENDAR','Working Days & Holidays','/lending/calendar',7) x ON m.code = 'LON';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('LON.CLIENT','VIEW,CREATE,EDIT,APPROVE'),('LON.APPLICATION','VIEW,CREATE,EDIT,DELETE,SUBMIT,APPROVE,PRINT'),
('LON.DISBURSE','VIEW,POST,REVERSE'),('LON.REPAYMENT','VIEW,CREATE,REVERSE'),('LON.PORTFOLIO','VIEW,EXPORT'),
('LON.PRODUCT','VIEW,CREATE,EDIT'),('LON.CALENDAR','VIEW,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
