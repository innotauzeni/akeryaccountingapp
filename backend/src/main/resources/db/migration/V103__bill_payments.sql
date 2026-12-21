-- Bill payments: selling ZESA tokens, airtime, DStv, Nyaradzo and other bills through a vending provider, from a prepaid float.
CREATE TABLE bill_setting (
    company_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, enabled BOOLEAN NOT NULL DEFAULT FALSE, base_url VARCHAR(300) NULL, username VARCHAR(150) NULL, password_cipher VARCHAR(600) NULL,
    demo_mode BOOLEAN NOT NULL DEFAULT TRUE, demo_vendor_number VARCHAR(60) NULL, live_vendor_number VARCHAR(60) NULL, terminal_id VARCHAR(60) NULL, aggregator VARCHAR(60) NULL,
    source_mobile VARCHAR(30) NULL, sms_token BOOLEAN NOT NULL DEFAULT TRUE, updated_by VARCHAR(190) NULL, updated_at DATETIME(6) NULL
);
CREATE TABLE bill_service (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, code VARCHAR(30) NOT NULL, name VARCHAR(100) NOT NULL, merchant VARCHAR(60) NOT NULL, product VARCHAR(80) NOT NULL,
    account_label VARCHAR(60) NOT NULL DEFAULT 'Account number', needs_validation BOOLEAN NOT NULL DEFAULT FALSE, is_airtime BOOLEAN NOT NULL DEFAULT FALSE, needs_product BOOLEAN NOT NULL DEFAULT FALSE,
    vendor_number VARCHAR(60) NULL, commission_pct DECIMAL(9,4) NOT NULL DEFAULT 0, fee_fixed DECIMAL(19,4) NOT NULL DEFAULT 0, fee_pct DECIMAL(9,4) NOT NULL DEFAULT 0,
    min_amount DECIMAL(19,4) NOT NULL DEFAULT 0, max_amount DECIMAL(19,4) NOT NULL DEFAULT 0, colour VARCHAR(10) NULL, sort_order INT NOT NULL DEFAULT 100, active BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE KEY uq_bill_service (company_id, code)
);
CREATE TABLE bill_txn (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL, number VARCHAR(30) NULL, service_code VARCHAR(30) NOT NULL, service_name VARCHAR(100) NOT NULL,
    merchant VARCHAR(60) NULL, product VARCHAR(80) NULL, account VARCHAR(80) NOT NULL, amount DECIMAL(19,4) NOT NULL, fee DECIMAL(19,4) NOT NULL DEFAULT 0, commission DECIMAL(19,4) NOT NULL DEFAULT 0,
    float_cost DECIMAL(19,4) NOT NULL DEFAULT 0, currency VARCHAR(10) NOT NULL, status VARCHAR(10) NOT NULL DEFAULT 'PENDING', response_code VARCHAR(10) NULL, narrative VARCHAR(500) NULL,
    vendor_reference VARCHAR(80) NULL, transaction_reference VARCHAR(120) NULL, token VARCHAR(1000) NULL, voucher VARCHAR(200) NULL, units VARCHAR(60) NULL, arrears VARCHAR(100) NULL,
    receipt_number VARCHAR(80) NULL, initial_balance VARCHAR(40) NULL, final_balance VARCHAR(40) NULL, customer_name VARCHAR(150) NULL, customer_phone VARCHAR(30) NULL, paid_to_account_id BIGINT NOT NULL,
    journal_id BIGINT NULL, posting_note VARCHAR(300) NULL, raw_response MEDIUMTEXT NULL, performed_by VARCHAR(190) NOT NULL, created_at DATETIME(6) NOT NULL,
    UNIQUE KEY uq_bill_txn (company_id, number), KEY ix_bill_txn (company_id, created_at), KEY ix_bill_txn_account (company_id, account)
);
CREATE TABLE bill_float (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL, topup_date DATE NOT NULL, amount DECIMAL(19,4) NOT NULL,
    paid_from_account_id BIGINT NOT NULL, reference VARCHAR(100) NULL, journal_id BIGINT NULL, created_by VARCHAR(190) NOT NULL, created_at DATETIME(6) NOT NULL, KEY ix_bill_float (company_id)
);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('1390','Bill payments float with the provider','ASSET','1000',1,NULL), ('4180','Bill payment fees and commission','INCOME','4000',1,NULL);
INSERT INTO posting_key (code, name, default_account_code, sort_order) VALUES
('BIL_FLOAT','Bill payments float with the provider','1390',80), ('BIL_INCOME','Bill payment fees and commission','4180',81);

INSERT INTO system_module (section_id, code, name, icon, sort_order, uuid, created_at)
SELECT id, 'BIL', 'Bill Payments', 'bolt', 11, UUID(), NOW(6) FROM section_module WHERE code = 'FINANCE';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'BIL.VEND' code, 'Sell Bills and Tokens' name, '/bills' route, 1 ord
      UNION ALL SELECT 'BIL.TXN','Bill Transactions','/bills/transactions',2 UNION ALL SELECT 'BIL.FLOAT','Provider Float','/bills/float',3
      UNION ALL SELECT 'BIL.SERVICE','Bill Services and Fees','/m/bill-services',4 UNION ALL SELECT 'BIL.SETUP','Provider Settings','/bills/setup',5) x
WHERE m.code = 'BIL';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('BIL.VEND','VIEW,CREATE'),('BIL.TXN','VIEW,EDIT'),('BIL.FLOAT','VIEW,CREATE'),('BIL.SERVICE','VIEW,CREATE,EDIT'),('BIL.SETUP','VIEW,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id WHERE o.name = 'SEC.ROLE.CREATE' AND NOT rp.is_deleted) r
JOIN permission n ON n.name LIKE 'BIL.%';
INSERT INTO billing_addon (code, name, monthly_price, description, active, module_code) VALUES
('MOD_BIL','Bill payments module',25,'Sell ZESA tokens, airtime, DStv, Nyaradzo and other bills from a prepaid float, with fees, commission and the accounting',1,'BIL');
