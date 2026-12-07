ALTER TABLE document_type
  ADD default_reset VARCHAR(10) NOT NULL DEFAULT 'YEAR',
  ADD approve_permission VARCHAR(90) NULL,
  ADD route VARCHAR(80) NULL;
UPDATE document_type SET approve_permission = 'FIN.JOURNAL.APPROVE', route = '/journals' WHERE code = 'JOURNAL';
INSERT INTO document_type (code,name,default_pattern,default_reset,approve_permission,route) VALUES
('CUSTOMER','Customer code','CUS{SEQ:5}','NEVER',NULL,NULL),
('SUPPLIER','Supplier code','SUP{SEQ:5}','NEVER',NULL,NULL),
('SALES_INVOICE','Sales invoice','INV/{BRANCH}/{YYYY}/{SEQ:5}','YEAR','AR.INVOICE.APPROVE','/trade/invoices'),
('SALES_CREDIT','Sales credit note','CRN/{BRANCH}/{YYYY}/{SEQ:5}','YEAR','AR.CREDIT.APPROVE','/trade/credit-notes'),
('PURCHASE_BILL','Supplier bill','BIL/{BRANCH}/{YYYY}/{SEQ:5}','YEAR','AP.BILL.APPROVE','/trade/bills'),
('PURCHASE_DEBIT','Supplier debit note','DBN/{BRANCH}/{YYYY}/{SEQ:5}','YEAR','AP.DEBIT.APPROVE','/trade/debit-notes'),
('RECEIPT','Customer receipt','RCT/{BRANCH}/{YYYY}/{SEQ:5}','YEAR',NULL,NULL),
('PAYMENT','Supplier payment','PMT/{BRANCH}/{YYYY}/{SEQ:5}','YEAR',NULL,NULL);

-- Journals raised by other modules can only be undone from that module.
ALTER TABLE journal ADD source VARCHAR(20) NOT NULL DEFAULT 'MANUAL';

-- Which ledger account each kind of automatic posting uses, per company.
CREATE TABLE posting_key (
  code VARCHAR(30) PRIMARY KEY, name VARCHAR(100) NOT NULL, default_account_code VARCHAR(20) NOT NULL, sort_order INT NOT NULL
);
INSERT INTO posting_key VALUES
('AR_CONTROL','Customers control (trade receivables)','1200',1),('AP_CONTROL','Suppliers control (trade payables)','2100',2),
('SALES','Default sales account','4100',3),('PURCHASES','Default purchases / expense account','6900',4),
('TAX_OUTPUT','Default tax on sales','2300',5),('TAX_INPUT','Default tax on purchases','1450',6),
('FX_GAIN','Exchange gains','4800',7),('FX_LOSS','Exchange losses','6800',8);
CREATE TABLE posting_account (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  posting_key VARCHAR(30) NOT NULL, account_id BIGINT NOT NULL,
  UNIQUE KEY uk_posting (company_id, posting_key),
  FOREIGN KEY (posting_key) REFERENCES posting_key(code), FOREIGN KEY (account_id) REFERENCES account(id)
);

CREATE TABLE tax_code (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  code VARCHAR(20) NOT NULL, name VARCHAR(100) NOT NULL, rate DECIMAL(9,4) NOT NULL,
  output_account_id BIGINT NULL, input_account_id BIGINT NULL, fiscal_tax_id INT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_tax (company_id, code), FOREIGN KEY (company_id) REFERENCES company(id),
  FOREIGN KEY (output_account_id) REFERENCES account(id), FOREIGN KEY (input_account_id) REFERENCES account(id)
);

CREATE TABLE party (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, kind VARCHAR(10) NOT NULL,
  code VARCHAR(30) NOT NULL, name VARCHAR(150) NOT NULL, tin VARCHAR(40), vat_number VARCHAR(40), email VARCHAR(190),
  phone VARCHAR(40), address VARCHAR(300), payment_terms_days INT NOT NULL DEFAULT 30, credit_limit DECIMAL(19,4) NULL,
  currency_code CHAR(3) NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_party (company_id, kind, code), FOREIGN KEY (company_id) REFERENCES company(id)
);

CREATE TABLE trade_document (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  document_type VARCHAR(30) NOT NULL, document_number VARCHAR(60) NULL, document_date DATE NOT NULL, due_date DATE NOT NULL,
  party_id BIGINT NOT NULL, currency_code CHAR(3) NOT NULL, exchange_rate DECIMAL(19,10) NOT NULL, tax_inclusive BOOLEAN NOT NULL,
  reference VARCHAR(60), notes VARCHAR(500), status VARCHAR(10) NOT NULL,
  net_total DECIMAL(19,4) NOT NULL, tax_total DECIMAL(19,4) NOT NULL, total DECIMAL(19,4) NOT NULL, base_total DECIMAL(19,4) NOT NULL,
  settled DECIMAL(19,4) NOT NULL DEFAULT 0, base_settled DECIMAL(19,4) NOT NULL DEFAULT 0, journal_id BIGINT NULL, version BIGINT NOT NULL DEFAULT 0,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_document (company_id, document_type, document_number), KEY ix_document (company_id, document_type, document_date),
  KEY ix_document_party (party_id, status),
  FOREIGN KEY (company_id) REFERENCES company(id), FOREIGN KEY (branch_id) REFERENCES branch(id),
  FOREIGN KEY (party_id) REFERENCES party(id), FOREIGN KEY (journal_id) REFERENCES journal(id)
);
CREATE TABLE trade_line (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, document_id BIGINT NOT NULL, line_no INT NOT NULL,
  account_id BIGINT NOT NULL, description VARCHAR(250) NOT NULL, quantity DECIMAL(19,4) NOT NULL, unit_price DECIMAL(19,4) NOT NULL,
  discount_percent DECIMAL(9,4) NOT NULL DEFAULT 0, tax_code_id BIGINT NULL,
  net DECIMAL(19,4) NOT NULL, tax DECIMAL(19,4) NOT NULL,
  FOREIGN KEY (document_id) REFERENCES trade_document(id), FOREIGN KEY (account_id) REFERENCES account(id),
  FOREIGN KEY (tax_code_id) REFERENCES tax_code(id)
);

CREATE TABLE payment (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  kind VARCHAR(10) NOT NULL, payment_number VARCHAR(60) NULL, payment_date DATE NOT NULL, party_id BIGINT NOT NULL,
  bank_account_id BIGINT NOT NULL, currency_code CHAR(3) NOT NULL, exchange_rate DECIMAL(19,10) NOT NULL, amount DECIMAL(19,4) NOT NULL,
  reference VARCHAR(60), status VARCHAR(10) NOT NULL, journal_id BIGINT NULL,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_payment (company_id, kind, payment_number), KEY ix_payment (company_id, kind, payment_date),
  FOREIGN KEY (party_id) REFERENCES party(id), FOREIGN KEY (bank_account_id) REFERENCES account(id), FOREIGN KEY (journal_id) REFERENCES journal(id)
);
CREATE TABLE payment_allocation (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, payment_id BIGINT NOT NULL, document_id BIGINT NOT NULL,
  amount DECIMAL(19,4) NOT NULL, base_amount DECIMAL(19,4) NOT NULL,
  FOREIGN KEY (payment_id) REFERENCES payment(id), FOREIGN KEY (document_id) REFERENCES trade_document(id)
);

-- Menus
INSERT INTO system_module (section_id,code,name,icon,sort_order)
SELECT s.id, x.code, x.name, x.icon, x.ord FROM section_module s
JOIN (SELECT 'AR' code,'Receivables' name,'users' icon,1 ord UNION ALL SELECT 'AP','Payables','building',2) x WHERE s.code='FINANCE';
INSERT INTO sub_module (module_id,code,name,route,sort_order)
SELECT m.id, x.code, x.name, x.route, x.ord FROM system_module m
JOIN (SELECT 'AR' mc,'AR.INVOICE' code,'Invoices' name,'/trade/invoices' route,1 ord
      UNION ALL SELECT 'AR','AR.RECEIPT','Receipts','/payments/receipts',2
      UNION ALL SELECT 'AR','AR.CREDIT','Credit Notes','/trade/credit-notes',3
      UNION ALL SELECT 'AR','AR.CUSTOMER','Customers','/m/customers',4
      UNION ALL SELECT 'AR','AR.AGEING','Customer Ageing','/reports/customer-ageing',5
      UNION ALL SELECT 'AP','AP.BILL','Supplier Bills','/trade/bills',1
      UNION ALL SELECT 'AP','AP.PAYMENT','Payments','/payments/payments',2
      UNION ALL SELECT 'AP','AP.DEBIT','Debit Notes','/trade/debit-notes',3
      UNION ALL SELECT 'AP','AP.SUPPLIER','Suppliers','/m/suppliers',4
      UNION ALL SELECT 'AP','AP.AGEING','Supplier Ageing','/reports/supplier-ageing',5
      UNION ALL SELECT 'FIN','FIN.TAX','Tax Codes','/m/tax-codes',5
      UNION ALL SELECT 'FIN','FIN.POSTING','Posting Accounts','/m/posting-accounts',6
      UNION ALL SELECT 'RPT','RPT.PL','Profit and Loss','/reports/profit-and-loss',3
      UNION ALL SELECT 'RPT','RPT.BS','Balance Sheet','/reports/balance-sheet',4) x ON x.mc=m.code;

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES
('AR.INVOICE','VIEW,CREATE,EDIT,DELETE,SUBMIT,APPROVE,POST,REVERSE,PRINT,EXPORT'),
('AR.CREDIT','VIEW,CREATE,EDIT,DELETE,SUBMIT,APPROVE,POST,REVERSE,PRINT,EXPORT'),
('AP.BILL','VIEW,CREATE,EDIT,DELETE,SUBMIT,APPROVE,POST,REVERSE,PRINT,EXPORT'),
('AP.DEBIT','VIEW,CREATE,EDIT,DELETE,SUBMIT,APPROVE,POST,REVERSE,PRINT,EXPORT'),
('AR.RECEIPT','VIEW,CREATE,REVERSE,PRINT,EXPORT'),('AP.PAYMENT','VIEW,CREATE,REVERSE,PRINT,EXPORT'),
('AR.CUSTOMER','VIEW,CREATE,EDIT,EXPORT'),('AP.SUPPLIER','VIEW,CREATE,EDIT,EXPORT'),
('AR.AGEING','VIEW,EXPORT'),('AP.AGEING','VIEW,EXPORT'),
('FIN.TAX','VIEW,CREATE,EDIT'),('FIN.POSTING','VIEW,EDIT'),('RPT.PL','VIEW,EXPORT'),('RPT.BS','VIEW,EXPORT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
UPDATE system_module SET uuid = UUID(), created_at = NOW(6) WHERE uuid IS NULL;
UPDATE sub_module SET uuid = UUID(), created_at = NOW(6) WHERE uuid IS NULL;
