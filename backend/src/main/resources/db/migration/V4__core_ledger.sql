CREATE TABLE account (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  code VARCHAR(20) NOT NULL, name VARCHAR(150) NOT NULL, account_type VARCHAR(10) NOT NULL,
  parent_id BIGINT NULL, postable BOOLEAN NOT NULL DEFAULT TRUE, currency_code CHAR(3) NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_account (company_id, code),
  FOREIGN KEY (company_id) REFERENCES company(id), FOREIGN KEY (parent_id) REFERENCES account(id)
);

-- Starting chart offered to a new company; edit the rows to change what is offered.
CREATE TABLE account_template (
  code VARCHAR(20) PRIMARY KEY, name VARCHAR(150) NOT NULL, account_type VARCHAR(10) NOT NULL,
  parent_code VARCHAR(20), postable BOOLEAN NOT NULL DEFAULT TRUE
);
INSERT INTO account_template VALUES
('1000','Assets','ASSET',NULL,FALSE),
('1100','Cash on hand','ASSET','1000',TRUE),('1110','Bank','ASSET','1000',TRUE),('1200','Trade receivables','ASSET','1000',TRUE),
('1300','Inventory','ASSET','1000',TRUE),('1400','Prepayments','ASSET','1000',TRUE),('1450','VAT input','ASSET','1000',TRUE),
('1500','Property, plant and equipment','ASSET','1000',TRUE),('1590','Accumulated depreciation','ASSET','1000',TRUE),
('1900','Inter-branch clearing','ASSET','1000',TRUE),
('2000','Liabilities','LIABILITY',NULL,FALSE),
('2100','Trade payables','LIABILITY','2000',TRUE),('2200','Accruals','LIABILITY','2000',TRUE),('2300','VAT output','LIABILITY','2000',TRUE),
('2400','Payroll liabilities','LIABILITY','2000',TRUE),('2500','Income tax payable','LIABILITY','2000',TRUE),('2700','Loans','LIABILITY','2000',TRUE),
('3000','Equity','EQUITY',NULL,FALSE),
('3100','Share capital','EQUITY','3000',TRUE),('3200','Retained earnings','EQUITY','3000',TRUE),
('4000','Income','INCOME',NULL,FALSE),
('4100','Sales','INCOME','4000',TRUE),('4200','Service income','INCOME','4000',TRUE),('4800','Exchange gains','INCOME','4000',TRUE),('4900','Other income','INCOME','4000',TRUE),
('5000','Cost of sales','EXPENSE',NULL,FALSE),('5100','Cost of goods sold','EXPENSE','5000',TRUE),
('6000','Expenses','EXPENSE',NULL,FALSE),
('6100','Salaries and wages','EXPENSE','6000',TRUE),('6200','Rent','EXPENSE','6000',TRUE),('6300','Utilities','EXPENSE','6000',TRUE),
('6400','Transport and travel','EXPENSE','6000',TRUE),('6500','Repairs and maintenance','EXPENSE','6000',TRUE),
('6600','Depreciation','EXPENSE','6000',TRUE),('6700','Bank charges','EXPENSE','6000',TRUE),('6800','Exchange losses','EXPENSE','6000',TRUE),
('6900','General expenses','EXPENSE','6000',TRUE);

CREATE TABLE exchange_rate (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  currency_code CHAR(3) NOT NULL, rate_date DATE NOT NULL, rate DECIMAL(19,10) NOT NULL,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_rate (company_id, currency_code, rate_date), FOREIGN KEY (company_id) REFERENCES company(id)
);

CREATE TABLE fiscal_year (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  name VARCHAR(40) NOT NULL, start_date DATE NOT NULL, end_date DATE NOT NULL,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_year (company_id, name), FOREIGN KEY (company_id) REFERENCES company(id)
);
CREATE TABLE accounting_period (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, fiscal_year_id BIGINT NOT NULL,
  name VARCHAR(40) NOT NULL, start_date DATE NOT NULL, end_date DATE NOT NULL, open BOOLEAN NOT NULL DEFAULT TRUE,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  KEY ix_period (company_id, start_date), FOREIGN KEY (fiscal_year_id) REFERENCES fiscal_year(id)
);

-- Document numbering
CREATE TABLE document_type (
  code VARCHAR(30) PRIMARY KEY, name VARCHAR(80) NOT NULL, default_pattern VARCHAR(60) NOT NULL
);
INSERT INTO document_type VALUES ('JOURNAL','Journal entry','JNL/{BRANCH}/{YYYY}/{SEQ:5}');
CREATE TABLE number_sequence (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  branch_id BIGINT NOT NULL DEFAULT 0, document_type VARCHAR(30) NOT NULL, pattern VARCHAR(60) NOT NULL,
  reset_period VARCHAR(10) NOT NULL DEFAULT 'YEAR', assign_on VARCHAR(10) NOT NULL DEFAULT 'SAVE', start_number BIGINT NOT NULL DEFAULT 1,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_sequence (company_id, branch_id, document_type), FOREIGN KEY (document_type) REFERENCES document_type(code)
);
CREATE TABLE number_counter (
  sequence_id BIGINT NOT NULL, branch_id BIGINT NOT NULL, period_key VARCHAR(7) NOT NULL, current_value BIGINT NOT NULL,
  PRIMARY KEY (sequence_id, branch_id, period_key), FOREIGN KEY (sequence_id) REFERENCES number_sequence(id)
);

-- Approval matrix
CREATE TABLE approval_rule (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NULL,
  name VARCHAR(100) NOT NULL, document_type VARCHAR(30) NOT NULL, min_amount DECIMAL(19,4) NOT NULL DEFAULT 0, max_amount DECIMAL(19,4) NULL,
  allow_self BOOLEAN NOT NULL DEFAULT FALSE, active BOOLEAN NOT NULL DEFAULT TRUE,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  FOREIGN KEY (document_type) REFERENCES document_type(code)
);
CREATE TABLE approval_level (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, rule_id BIGINT NOT NULL, level_no INT NOT NULL,
  role_id BIGINT NOT NULL, required_count INT NOT NULL DEFAULT 1,
  FOREIGN KEY (rule_id) REFERENCES approval_rule(id), FOREIGN KEY (role_id) REFERENCES role(id)
);
CREATE TABLE approval_request (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  document_type VARCHAR(30) NOT NULL, document_id BIGINT NOT NULL, title VARCHAR(250) NOT NULL, amount DECIMAL(19,4) NOT NULL,
  status VARCHAR(10) NOT NULL, current_level INT NOT NULL, allow_self BOOLEAN NOT NULL, rule_name VARCHAR(100) NOT NULL,
  submitted_by BIGINT NOT NULL, submitted_by_name VARCHAR(190),
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  KEY ix_request (company_id, status), KEY ix_request_doc (document_type, document_id)
);
-- Copy of the rule's levels at submission, so later rule changes do not rewrite history.
CREATE TABLE approval_step (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, request_id BIGINT NOT NULL, level_no INT NOT NULL,
  role_id BIGINT NOT NULL, required_count INT NOT NULL,
  FOREIGN KEY (request_id) REFERENCES approval_request(id)
);
CREATE TABLE approval_action (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, request_id BIGINT NOT NULL, level_no INT NOT NULL,
  user_id BIGINT NOT NULL, user_name VARCHAR(190), action VARCHAR(10) NOT NULL, comment VARCHAR(500), created_at DATETIME(6) NOT NULL,
  FOREIGN KEY (request_id) REFERENCES approval_request(id)
);

CREATE TABLE journal (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  journal_number VARCHAR(60) NULL, journal_date DATE NOT NULL, currency_code CHAR(3) NOT NULL, exchange_rate DECIMAL(19,10) NOT NULL,
  description VARCHAR(250) NOT NULL, reference VARCHAR(60), status VARCHAR(10) NOT NULL, reversal_of_id BIGINT NULL,
  total DECIMAL(19,4) NOT NULL, base_total DECIMAL(19,4) NOT NULL, posted_at DATETIME(6), posted_by VARCHAR(190), version BIGINT NOT NULL DEFAULT 0,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_journal_number (company_id, journal_number), KEY ix_journal (company_id, branch_id, journal_date),
  FOREIGN KEY (company_id) REFERENCES company(id), FOREIGN KEY (branch_id) REFERENCES branch(id), FOREIGN KEY (reversal_of_id) REFERENCES journal(id)
);
CREATE TABLE journal_line (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, journal_id BIGINT NOT NULL, line_no INT NOT NULL,
  account_id BIGINT NOT NULL, description VARCHAR(250),
  debit DECIMAL(19,4) NOT NULL, credit DECIMAL(19,4) NOT NULL, base_debit DECIMAL(19,4) NOT NULL, base_credit DECIMAL(19,4) NOT NULL,
  KEY ix_line_account (account_id), FOREIGN KEY (journal_id) REFERENCES journal(id), FOREIGN KEY (account_id) REFERENCES account(id)
);
-- Updated in the posting transaction so reports never add up every line.
CREATE TABLE account_daily_balance (
  company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL, account_id BIGINT NOT NULL, balance_date DATE NOT NULL,
  tenant_id BIGINT NOT NULL, debit DECIMAL(19,4) NOT NULL, credit DECIMAL(19,4) NOT NULL,
  PRIMARY KEY (company_id, account_id, balance_date, branch_id), FOREIGN KEY (account_id) REFERENCES account(id)
);

-- Menus
UPDATE system_action SET name = 'Submit' WHERE code = 'SUBMIT';
INSERT INTO section_module (code,name,sort_order,color) VALUES ('FINANCE','Finance',10,'#10b981');
INSERT INTO system_module (section_id,code,name,icon,sort_order)
SELECT s.id, x.code, x.name, x.icon, x.ord FROM section_module s
JOIN (SELECT 'FIN' code,'General Ledger' name,'book' icon,10 ord
      UNION ALL SELECT 'APR','Approvals','check',20
      UNION ALL SELECT 'RPT','Financial Reports','chart',30) x WHERE s.code='FINANCE';
INSERT INTO sub_module (module_id,code,name,route,sort_order)
SELECT m.id, x.code, x.name, x.route, x.ord FROM system_module m
JOIN (SELECT 'FIN' mc,'FIN.JOURNAL' code,'Journals' name,'/journals' route,1 ord
      UNION ALL SELECT 'FIN','FIN.ACCOUNT','Chart of Accounts','/m/accounts',2
      UNION ALL SELECT 'FIN','FIN.RATE','Exchange Rates','/m/rates',3
      UNION ALL SELECT 'FIN','FIN.PERIOD','Fiscal Periods','/m/periods',4
      UNION ALL SELECT 'APR','APR.INBOX','My Approvals','/approvals',1
      UNION ALL SELECT 'APR','APR.RULE','Approval Matrix','/m/approval-rules',2
      UNION ALL SELECT 'RPT','RPT.TRIAL','Trial Balance','/reports/trial-balance',1
      UNION ALL SELECT 'RPT','RPT.LEDGER','General Ledger','/reports/ledger',2
      UNION ALL SELECT 'SET','SET.NUMBERING','Document Numbering','/m/numbering',2) x ON x.mc=m.code;

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES
('FIN.JOURNAL','VIEW,CREATE,EDIT,DELETE,SUBMIT,APPROVE,POST,REVERSE,PRINT,EXPORT'),
('FIN.ACCOUNT','VIEW,CREATE,EDIT,EXPORT'),('FIN.RATE','VIEW,CREATE,EDIT,EXPORT'),('FIN.PERIOD','VIEW,CREATE,EDIT'),
('APR.INBOX','VIEW'),('APR.RULE','VIEW,CREATE,EDIT'),
('RPT.TRIAL','VIEW,EXPORT'),('RPT.LEDGER','VIEW,EXPORT'),('SET.NUMBERING','VIEW,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
UPDATE section_module SET uuid = UUID(), created_at = NOW(6) WHERE uuid IS NULL;
UPDATE system_module SET uuid = UUID(), created_at = NOW(6) WHERE uuid IS NULL;
UPDATE sub_module SET uuid = UUID(), created_at = NOW(6) WHERE uuid IS NULL;
