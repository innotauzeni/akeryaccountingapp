-- A third menu level: screens sharing a group name appear under one folder.
ALTER TABLE sub_module ADD group_name VARCHAR(60) NULL;

CREATE TABLE unit_template (code VARCHAR(10) PRIMARY KEY, name VARCHAR(60) NOT NULL);
INSERT INTO unit_template VALUES ('EA','Each'),('BOX','Box'),('PACK','Pack'),('KG','Kilogram'),('L','Litre'),('M','Metre'),('HR','Hour'),('DAY','Day');

CREATE TABLE product_category (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  name VARCHAR(100) NOT NULL, description VARCHAR(250), parent_id BIGINT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_category (company_id, name), FOREIGN KEY (parent_id) REFERENCES product_category(id)
);
CREATE TABLE unit_of_measure (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  code VARCHAR(10) NOT NULL, name VARCHAR(60) NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_unit (company_id, code)
);
CREATE TABLE product (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  code VARCHAR(30) NOT NULL, name VARCHAR(200) NOT NULL, description VARCHAR(500), product_type VARCHAR(10) NOT NULL,
  category_id BIGINT NULL, unit_id BIGINT NULL, barcode VARCHAR(60), hs_code VARCHAR(8),
  sales_price DECIMAL(19,4) NOT NULL DEFAULT 0, purchase_price DECIMAL(19,4) NOT NULL DEFAULT 0,
  tax_code_id BIGINT NULL, sales_account_id BIGINT NULL, purchase_account_id BIGINT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_product (company_id, code),
  FOREIGN KEY (category_id) REFERENCES product_category(id), FOREIGN KEY (unit_id) REFERENCES unit_of_measure(id),
  FOREIGN KEY (tax_code_id) REFERENCES tax_code(id)
);
ALTER TABLE trade_line ADD product_id BIGINT NULL, ADD FOREIGN KEY (product_id) REFERENCES product(id);
ALTER TABLE trade_document ADD original_document_id BIGINT NULL, ADD FOREIGN KEY (original_document_id) REFERENCES trade_document(id);

INSERT INTO document_type (code,name,default_pattern,default_reset) VALUES
('PRODUCT','Product code','PRD{SEQ:5}','NEVER'),
('SPEND','Money spent','SPD/{BRANCH}/{YYYY}/{SEQ:5}','YEAR'),
('RECEIVE','Money received','RCV/{BRANCH}/{YYYY}/{SEQ:5}','YEAR'),
('TRANSFER','Bank transfer','TRF/{BRANCH}/{YYYY}/{SEQ:5}','YEAR');

CREATE TABLE cash_document (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  kind VARCHAR(10) NOT NULL, document_number VARCHAR(60) NOT NULL, document_date DATE NOT NULL,
  account_id BIGINT NOT NULL, to_account_id BIGINT NULL, currency_code CHAR(3) NOT NULL, exchange_rate DECIMAL(19,10) NOT NULL,
  payee VARCHAR(150), reference VARCHAR(60), description VARCHAR(250) NOT NULL, total DECIMAL(19,4) NOT NULL,
  status VARCHAR(10) NOT NULL, journal_id BIGINT NULL,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_cash (company_id, kind, document_number), KEY ix_cash (company_id, kind, document_date),
  FOREIGN KEY (account_id) REFERENCES account(id), FOREIGN KEY (to_account_id) REFERENCES account(id), FOREIGN KEY (journal_id) REFERENCES journal(id)
);

-- Fiscalisation through FiscalHub. The token is stored encrypted.
CREATE TABLE fiscal_device (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  device_id VARCHAR(60) NOT NULL, token_cipher VARCHAR(500) NOT NULL, auto_fiscalise BOOLEAN NOT NULL DEFAULT FALSE, active BOOLEAN NOT NULL DEFAULT TRUE,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_fiscal_branch (branch_id), FOREIGN KEY (branch_id) REFERENCES branch(id)
);
CREATE TABLE fiscal_receipt (
  document_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, external_ref VARCHAR(100) NOT NULL,
  gateway_id VARCHAR(60), status VARCHAR(20) NOT NULL, receipt_global_no BIGINT, fiscal_day_no INT, qr_url VARCHAR(500),
  total DECIMAL(19,4), error_code VARCHAR(60), error_message VARCHAR(500), updated_at DATETIME(6) NOT NULL,
  FOREIGN KEY (document_id) REFERENCES trade_document(id)
);

-- Menu layout
UPDATE section_module SET name = 'Business Operations', color = '#c4b5fd' WHERE code = 'FINANCE';
INSERT INTO system_module (section_id,code,name,icon,sort_order)
SELECT s.id, x.code, x.name, x.icon, x.ord FROM section_module s
JOIN (SELECT 'PRD' code,'Product Management' name,'box' icon,1 ord UNION ALL SELECT 'CUS','Customer Management','users',3) x WHERE s.code='FINANCE';
UPDATE system_module SET name='Procurement Management', icon='truck', sort_order=2 WHERE code='AP';
UPDATE system_module SET name='Sales Management', icon='briefcase', sort_order=4 WHERE code='AR';
UPDATE system_module SET name='Accounting', icon='book', sort_order=5 WHERE code='FIN';
UPDATE system_module SET sort_order=6 WHERE code='APR';
UPDATE system_module SET name='Reports & Analytics', sort_order=7 WHERE code='RPT';

UPDATE sub_module SET module_id = (SELECT id FROM system_module WHERE code='CUS') WHERE code IN ('AR.CUSTOMER','AR.AGEING');
UPDATE sub_module SET group_name='Ledger Setup' WHERE code IN ('FIN.RATE','FIN.PERIOD','FIN.TAX','FIN.POSTING');

INSERT INTO sub_module (module_id,code,name,route,sort_order,group_name)
SELECT m.id, x.code, x.name, x.route, x.ord, x.grp FROM system_module m
JOIN (SELECT 'PRD' mc,'PRD.PRODUCT' code,'Products' name,'/m/products' route,1 ord,CAST(NULL AS CHAR(60)) grp
      UNION ALL SELECT 'PRD','PRD.CATEGORY','Categories','/m/product-categories',2,NULL
      UNION ALL SELECT 'PRD','PRD.UNIT','Units of Measure','/m/units',3,NULL
      UNION ALL SELECT 'FIN','CSH.SPEND','Spend Money','/cash/spend',-3,'Cashbook Management'
      UNION ALL SELECT 'FIN','CSH.RECEIVE','Receive Money','/cash/receive',-2,'Cashbook Management'
      UNION ALL SELECT 'FIN','CSH.TRANSFER','Bank Transfers','/cash/transfer',-1,'Cashbook Management'
      UNION ALL SELECT 'SET','SET.FISCAL','Fiscal Devices','/m/fiscal-devices',3,NULL) x ON x.mc=m.code;

INSERT INTO system_action (code,name,sort_order,uuid,created_at) VALUES ('FISCALISE','Fiscalise',13,UUID(),NOW(6));
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES
('PRD.PRODUCT','VIEW,CREATE,EDIT,EXPORT'),('PRD.CATEGORY','VIEW,CREATE,EDIT'),('PRD.UNIT','VIEW,CREATE,EDIT'),
('CSH.SPEND','VIEW,CREATE,REVERSE,EXPORT'),('CSH.RECEIVE','VIEW,CREATE,REVERSE,EXPORT'),('CSH.TRANSFER','VIEW,CREATE,REVERSE,EXPORT'),
('SET.FISCAL','VIEW,CREATE,EDIT'),('AR.INVOICE','FISCALISE'),('AR.CREDIT','FISCALISE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
UPDATE system_module SET uuid = UUID(), created_at = NOW(6) WHERE uuid IS NULL;
UPDATE sub_module SET uuid = UUID(), created_at = NOW(6) WHERE uuid IS NULL;

-- Roles keep what they had after screens moved between main menus.
INSERT IGNORE INTO role_menu (tenant_id,role_id,system_module_id,uuid,created_at)
SELECT DISTINCT rp.tenant_id, rp.role_id, s.module_id, UUID(), NOW(6) FROM role_permission rp
JOIN permission p ON p.id = rp.permission_id JOIN sub_module s ON s.id = p.sub_module_id;

-- Look and feel
UPDATE setting_definition SET default_value = '#4f46e5' WHERE setting_key = 'theme.primary';
UPDATE setting_definition SET default_value = '#667eea', label = 'Sidebar colour (top)' WHERE setting_key = 'theme.sidebar';
INSERT INTO setting_definition VALUES ('theme.sidebarEnd','Theme','Sidebar colour (bottom)','COLOR','#764ba2',12);
