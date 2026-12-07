-- inverted: the rate is quoted as units of the foreign currency per 1 of the base (e.g. ZAR 18.50 to USD 1)
CREATE TABLE bdc_rate (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, currency_code CHAR(3) NOT NULL,
  buy_rate DECIMAL(19,10) NOT NULL, sell_rate DECIMAL(19,10) NOT NULL, inverted BOOLEAN NOT NULL,
  rate_date DATE NOT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_bdc_rate (company_id, currency_code, id)
);
CREATE TABLE bdc_till (
  branch_id BIGINT NOT NULL, currency_code CHAR(3) NOT NULL, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  account_id BIGINT NOT NULL, quantity DECIMAL(19,4) NOT NULL DEFAULT 0, cost DECIMAL(19,4) NOT NULL DEFAULT 0,
  PRIMARY KEY (branch_id, currency_code), UNIQUE KEY uk_bdc_till (account_id)
);
CREATE TABLE bdc_setting (company_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, id_required_from DECIMAL(19,4) NOT NULL);
CREATE TABLE bdc_deal (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  number VARCHAR(60) NOT NULL, deal_date DATE NOT NULL, direction VARCHAR(4) NOT NULL, currency_code CHAR(3) NOT NULL,
  quantity DECIMAL(19,4) NOT NULL, rate DECIMAL(19,10) NOT NULL, inverted BOOLEAN NOT NULL, value DECIMAL(19,4) NOT NULL,
  commission DECIMAL(19,4) NOT NULL, cost DECIMAL(19,4) NOT NULL, profit DECIMAL(19,4) NOT NULL,
  customer_name VARCHAR(150), customer_id_number VARCHAR(40), purpose VARCHAR(150),
  status VARCHAR(10) NOT NULL, foreign_journal_id BIGINT NOT NULL, base_journal_id BIGINT NOT NULL,
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_bdc_deal (company_id, deal_date),
  FOREIGN KEY (foreign_journal_id) REFERENCES journal(id), FOREIGN KEY (base_journal_id) REFERENCES journal(id)
);
CREATE TABLE bdc_movement (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  movement_date DATE NOT NULL, kind VARCHAR(8) NOT NULL, currency_code CHAR(3) NOT NULL, quantity DECIMAL(19,4) NOT NULL,
  expected DECIMAL(19,4) NULL, note VARCHAR(250), journal_id BIGINT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL
);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('1920','Currency dealing clearing','ASSET','1000',TRUE,'Current assets'),
('4880','Bureau commission','INCOME','4000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '4900') x)),
('6760','Till differences','EXPENSE','6000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '6700') x));
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t
JOIN account s ON s.code = CASE t.code WHEN '1920' THEN '1900' WHEN '4880' THEN '4900' ELSE '6700' END AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code IN ('1920','4880','6760') AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES
('BDC_CLEARING','Currency dealing clearing','1920',23),('BDC_COMMISSION','Bureau commission','4880',24),('BDC_DIFFERENCE','Till differences','6760',25);

INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES
('BDC_DEAL','Bureau receipt','FX/{BRANCH}/{YYYY}/{SEQ:6}','YEAR',NULL,NULL);

INSERT INTO system_module (section_id, code, name, icon, sort_order, uuid, created_at)
SELECT id, 'BDC', 'Bureau de Change', 'globe', 6, UUID(), NOW(6) FROM section_module WHERE code = 'FINANCE';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'BDC.DEAL' code,'Dealing Desk' name,'/bureau/desk' route,1 ord
      UNION ALL SELECT 'BDC.RATE','Rate Board','/bureau/rates',2
      UNION ALL SELECT 'BDC.TILL','Tills & Cash-up','/bureau/tills',3
      UNION ALL SELECT 'BDC.REPORT','Dealing Report','/bureau/report',4) x ON m.code = 'BDC';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('BDC.DEAL','VIEW,CREATE,REVERSE'),('BDC.RATE','VIEW,EDIT'),('BDC.TILL','VIEW,CREATE,EDIT'),('BDC.REPORT','VIEW,EXPORT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
