-- System errors belong to the system owner only.
UPDATE sub_module SET module_id = (SELECT id FROM system_module WHERE code='PLT'), sort_order = 6 WHERE code='LOG.ERROR';
DELETE rp FROM role_permission rp JOIN permission p ON p.id = rp.permission_id WHERE p.name LIKE 'LOG.ERROR.%';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT id,'PLT.AUDIT','All Audit Logs','/m/platform-audit',7,UUID(),NOW(6) FROM system_module WHERE code='PLT';

-- A role may serve one company, or every company of the organisation (NULL).
ALTER TABLE role ADD company_id BIGINT NULL;

-- Every permission reads as a plain English sentence; {screen} is the menu name.
ALTER TABLE system_action ADD sentence VARCHAR(160) NULL;
UPDATE system_action SET sentence = CASE code
  WHEN 'VIEW' THEN 'Open {screen} and read what is in it'
  WHEN 'CREATE' THEN 'Add new entries in {screen}'
  WHEN 'EDIT' THEN 'Change existing entries in {screen}'
  WHEN 'DELETE' THEN 'Delete or remove entries in {screen}'
  WHEN 'SUBMIT' THEN 'Send {screen} for approval'
  WHEN 'APPROVE' THEN 'Approve or reject {screen}'
  WHEN 'POST' THEN 'Post {screen} to the accounts (this cannot be edited afterwards)'
  WHEN 'REVERSE' THEN 'Cancel or reverse posted {screen}'
  WHEN 'PRINT' THEN 'Print {screen}'
  WHEN 'EXPORT' THEN 'Download {screen} as a file'
  WHEN 'RESET_PASSWORD' THEN 'Set a new password for another user'
  WHEN 'IMPERSONATE' THEN 'Sign in as another user'
  WHEN 'FISCALISE' THEN 'Send {screen} to ZIMRA (fiscalise)'
  ELSE CONCAT(name, ' {screen}') END;

-- Bank reconciliation
CREATE TABLE bank_reconciliation (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, account_id BIGINT NOT NULL,
  statement_date DATE NOT NULL, statement_balance DECIMAL(19,4) NOT NULL, status VARCHAR(10) NOT NULL,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  FOREIGN KEY (company_id) REFERENCES company(id), FOREIGN KEY (account_id) REFERENCES account(id)
);
ALTER TABLE journal_line ADD reconciliation_id BIGINT NULL, ADD FOREIGN KEY (reconciliation_id) REFERENCES bank_reconciliation(id);

-- Fixed assets
CREATE TABLE fixed_asset (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  code VARCHAR(30) NOT NULL, name VARCHAR(150) NOT NULL, serial_number VARCHAR(60), acquired_on DATE NOT NULL,
  cost DECIMAL(19,4) NOT NULL, residual_value DECIMAL(19,4) NOT NULL DEFAULT 0, useful_life_months INT NOT NULL,
  accumulated DECIMAL(19,4) NOT NULL DEFAULT 0, depreciated_to DATE NULL,
  accumulated_account_id BIGINT NOT NULL, expense_account_id BIGINT NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_asset (company_id, code), FOREIGN KEY (branch_id) REFERENCES branch(id),
  FOREIGN KEY (accumulated_account_id) REFERENCES account(id), FOREIGN KEY (expense_account_id) REFERENCES account(id)
);
CREATE TABLE depreciation_run (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  month_end DATE NOT NULL, total DECIMAL(19,4) NOT NULL, journal_id BIGINT NOT NULL, status VARCHAR(10) NOT NULL,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  FOREIGN KEY (journal_id) REFERENCES journal(id)
);
CREATE TABLE depreciation_charge (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, run_id BIGINT NOT NULL, asset_id BIGINT NOT NULL,
  amount DECIMAL(19,4) NOT NULL, previous_to DATE NULL,
  FOREIGN KEY (run_id) REFERENCES depreciation_run(id), FOREIGN KEY (asset_id) REFERENCES fixed_asset(id)
);
INSERT INTO document_type (code,name,default_pattern,default_reset) VALUES ('ASSET','Fixed asset code','FA{SEQ:5}','NEVER');

-- Menus
INSERT INTO system_module (section_id,code,name,icon,sort_order,uuid,created_at)
SELECT id,'FAS','Fixed Assets','building',6,UUID(),NOW(6) FROM section_module WHERE code='FINANCE';
INSERT INTO sub_module (module_id,code,name,route,sort_order,group_name,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, x.grp, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'FIN' mc,'CSH.RECON' code,'Bank Reconciliation' name,'/cash/reconciliation' route,0 ord,'Cashbook Management' grp
      UNION ALL SELECT 'FAS','FAS.ASSET','Asset Register','/m/assets',1,NULL
      UNION ALL SELECT 'FAS','FAS.DEPRECIATION','Depreciation','/assets/depreciation',2,NULL) x ON x.mc=m.code;

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('PLT.AUDIT','VIEW,EXPORT'),('CSH.RECON','VIEW,CREATE,REVERSE'),
('FAS.ASSET','VIEW,CREATE,EDIT,EXPORT'),('FAS.DEPRECIATION','VIEW,CREATE,REVERSE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
