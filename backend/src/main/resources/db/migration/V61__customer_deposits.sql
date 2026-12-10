-- Money a customer pays before there is an invoice: held as a liability, then applied to invoices.
CREATE TABLE customer_deposit (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL, party_id BIGINT NOT NULL,
  deposit_number VARCHAR(60) NOT NULL, deposit_date DATE NOT NULL, currency_code CHAR(3) NOT NULL, exchange_rate DECIMAL(19,10) NOT NULL,
  amount DECIMAL(19,4) NOT NULL, applied DECIMAL(19,4) NOT NULL DEFAULT 0, base_amount DECIMAL(19,4) NOT NULL, base_applied DECIMAL(19,4) NOT NULL DEFAULT 0,
  reference VARCHAR(60), status VARCHAR(10) NOT NULL DEFAULT 'POSTED', bank_account_id BIGINT NOT NULL, journal_id BIGINT NULL,
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_deposit_party (company_id, party_id, status)
);
CREATE TABLE deposit_application (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, deposit_id BIGINT NOT NULL, document_id BIGINT NOT NULL, applied_on DATE NOT NULL,
  amount DECIMAL(19,4) NOT NULL, base_amount DECIMAL(19,4) NOT NULL, deposit_base DECIMAL(19,4) NOT NULL, journal_id BIGINT NULL, status VARCHAR(10) NOT NULL DEFAULT 'APPLIED',
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_dep_app (deposit_id), KEY ix_dep_doc (document_id)
);
INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('2270','Customer deposits (paid in advance)','LIABILITY','2000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '2250') x));
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t JOIN account s ON s.code = '2250' AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code = '2270' AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES ('CUSTOMER_DEPOSITS','Customer deposits (paid in advance)','2270',43);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'AR.DEPOSIT', 'Customer Deposits', '/payments/deposits', s.sort_order + 1, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'AR.RECEIPT';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('AR.DEPOSIT','VIEW,CREATE,REVERSE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'AR.RECEIPT.VIEW' JOIN permission n ON n.name = 'AR.DEPOSIT.VIEW' WHERE NOT rp.is_deleted;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'AR.RECEIPT.CREATE' JOIN permission n ON n.name = 'AR.DEPOSIT.CREATE' WHERE NOT rp.is_deleted;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'AR.RECEIPT.REVERSE' JOIN permission n ON n.name = 'AR.DEPOSIT.REVERSE' WHERE NOT rp.is_deleted;
