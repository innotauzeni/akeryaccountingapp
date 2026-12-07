-- Audit and soft delete columns on every master entity
DELIMITER $$
CREATE PROCEDURE add_base(IN t VARCHAR(64))
BEGIN
  SET @s = CONCAT('ALTER TABLE ', t, ' ADD uuid CHAR(36) NULL, ADD created_at_x DATETIME(6) NULL,',
    ' ADD updated_at DATETIME(6) NULL, ADD deleted_at DATETIME(6) NULL, ADD created_by VARCHAR(190) NULL,',
    ' ADD updated_by VARCHAR(190) NULL, ADD deleted_by VARCHAR(190) NULL, ADD is_deleted BOOLEAN NOT NULL DEFAULT FALSE');
  PREPARE p FROM @s; EXECUTE p; DEALLOCATE PREPARE p;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = t AND column_name = 'created_at') THEN
    SET @s = CONCAT('ALTER TABLE ', t, ' DROP COLUMN created_at_x');
  ELSE
    SET @s = CONCAT('ALTER TABLE ', t, ' RENAME COLUMN created_at_x TO created_at');
  END IF;
  PREPARE p FROM @s; EXECUTE p; DEALLOCATE PREPARE p;
  SET @s = CONCAT('UPDATE ', t, ' SET uuid = UUID(), created_at = COALESCE(created_at, NOW(6))');
  PREPARE p FROM @s; EXECUTE p; DEALLOCATE PREPARE p;
END$$
DELIMITER ;

CREATE TABLE system_action (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(60) NOT NULL,
  sort_order INT NOT NULL
);
CREATE TABLE permission (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  sub_module_id BIGINT NOT NULL,
  system_action_id BIGINT NOT NULL,
  name VARCHAR(90) NOT NULL UNIQUE,
  display_name VARCHAR(150) NOT NULL,
  module VARCHAR(80) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  FOREIGN KEY (sub_module_id) REFERENCES sub_module(id),
  FOREIGN KEY (system_action_id) REFERENCES system_action(id)
);

ALTER TABLE section_module ADD color VARCHAR(7) NOT NULL DEFAULT '#64748b', ADD active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE system_module MODIFY icon VARCHAR(40), ADD description VARCHAR(250), ADD platform_only BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE sub_module ADD icon VARCHAR(40), ADD description VARCHAR(250);
UPDATE system_module SET icon = CASE code WHEN 'ORG' THEN 'building' WHEN 'SEC' THEN 'shield' WHEN 'LOG' THEN 'list' ELSE 'settings' END;

INSERT INTO section_module (code,name,sort_order,color) VALUES ('PLATFORM','Platform Owner',95,'#f59e0b');
INSERT INTO system_module (section_id,code,name,icon,sort_order,platform_only)
SELECT id,'PLT','Platform Control','globe',5,TRUE FROM section_module WHERE code='PLATFORM';
INSERT INTO sub_module (module_id,code,name,route,sort_order)
SELECT m.id, x.code, x.name, x.route, x.ord FROM system_module m
JOIN (SELECT 'PLT.TENANT' code,'Organisations' name,'/m/tenants' route,1 ord
      UNION ALL SELECT 'PLT.USER','All Users','/m/platform-users',2
      UNION ALL SELECT 'PLT.CURRENCY','Currencies','/m/currencies',3
      UNION ALL SELECT 'PLT.CATEGORY','Business Categories','/m/categories',4
      UNION ALL SELECT 'PLT.MENU','Menu Setup','/m/menus',5) x WHERE m.code='PLT';

INSERT INTO system_action (code,name,sort_order) VALUES
('VIEW','View',1),('CREATE','Add',2),('EDIT','Edit',3),('DELETE','Delete',4),('SUBMIT','Submit',5),('APPROVE','Approve',6),
('POST','Post',7),('REVERSE','Reverse',8),('PRINT','Print',9),('EXPORT','Export',10),('RESET_PASSWORD','Reset password',11),
('IMPERSONATE','Sign in as',12);

CREATE TEMPORARY TABLE seed (code VARCHAR(60), action VARCHAR(30));
INSERT INTO seed SELECT s.code, a.action FROM sub_module_action a JOIN sub_module s ON s.id = a.sub_module_id;
INSERT INTO seed VALUES ('SEC.USER','RESET_PASSWORD'),
('PLT.TENANT','VIEW'),('PLT.TENANT','EDIT'),
('PLT.USER','VIEW'),('PLT.USER','EDIT'),('PLT.USER','RESET_PASSWORD'),('PLT.USER','IMPERSONATE'),
('PLT.CURRENCY','VIEW'),('PLT.CURRENCY','CREATE'),('PLT.CURRENCY','EDIT'),
('PLT.CATEGORY','VIEW'),('PLT.CATEGORY','CREATE'),('PLT.CATEGORY','EDIT'),
('PLT.MENU','VIEW'),('PLT.MENU','EDIT');
INSERT INTO seed SELECT code,'EXPORT' FROM sub_module WHERE code IN
('ORG.COMPANY','ORG.BRANCH','SEC.USER','LOG.AUDIT','LOG.LOGIN','LOG.VISIT','LOG.ERROR');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON a.code = x.action JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;

ALTER TABLE role_permission RENAME TO role_permission_old;
CREATE TABLE role_permission (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  role_id BIGINT NOT NULL,
  permission_id BIGINT NOT NULL,
  UNIQUE KEY uk_role_permission (role_id, permission_id),
  FOREIGN KEY (role_id) REFERENCES role(id),
  FOREIGN KEY (permission_id) REFERENCES permission(id)
);
CREATE TABLE role_menu (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  role_id BIGINT NOT NULL,
  system_module_id BIGINT NOT NULL,
  UNIQUE KEY uk_role_menu (role_id, system_module_id),
  FOREIGN KEY (role_id) REFERENCES role(id),
  FOREIGN KEY (system_module_id) REFERENCES system_module(id)
);
INSERT INTO role_permission (tenant_id,role_id,permission_id)
SELECT r.tenant_id, r.id, p.id FROM role_permission_old o JOIN role r ON r.id = o.role_id JOIN permission p ON p.name = o.permission;
INSERT INTO role_menu (tenant_id,role_id,system_module_id)
SELECT DISTINCT rp.tenant_id, rp.role_id, s.module_id FROM role_permission rp
JOIN permission p ON p.id = rp.permission_id JOIN sub_module s ON s.id = p.sub_module_id;
DROP TABLE role_permission_old;
DROP TABLE sub_module_action;
UPDATE role SET name = 'Super Admin' WHERE system_role AND name = 'Administrator';

CREATE TABLE currency (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  code CHAR(3) NOT NULL UNIQUE,
  name VARCHAR(60) NOT NULL,
  symbol VARCHAR(8),
  decimal_places INT NOT NULL DEFAULT 2,
  active BOOLEAN NOT NULL DEFAULT TRUE
);
INSERT INTO currency (code,name,symbol) VALUES ('USD','US Dollar','$'),('ZWG','Zimbabwe Gold','ZiG'),('ZAR','South African Rand','R'),
('GBP','Pound Sterling','£'),('EUR','Euro','€'),('BWP','Botswana Pula','P'),('ZMW','Zambian Kwacha','K'),('MZN','Mozambican Metical','MT'),
('MWK','Malawian Kwacha','MK'),('NAD','Namibian Dollar','N$'),('KES','Kenyan Shilling','KSh'),('TZS','Tanzanian Shilling','TSh'),
('UGX','Ugandan Shilling','USh'),('NGN','Nigerian Naira','₦'),('GHS','Ghanaian Cedi','GH₵'),('CNY','Chinese Yuan','¥'),
('INR','Indian Rupee','₹'),('JPY','Japanese Yen','¥'),('AED','UAE Dirham','AED'),('AUD','Australian Dollar','A$'),
('CAD','Canadian Dollar','C$'),('CHF','Swiss Franc','CHF');
UPDATE currency SET decimal_places = 0 WHERE code IN ('JPY','UGX');

CREATE TABLE business_category (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  active BOOLEAN NOT NULL DEFAULT TRUE
);
INSERT INTO business_category (name) VALUES ('Retail'),('Wholesale & Distribution'),('Manufacturing'),('Professional Services'),
('Hospitality'),('Healthcare'),('Education'),('Construction'),('Agriculture'),('Mining'),('Transport & Logistics'),
('Non-profit'),('Public Sector'),('Financial Services'),('Technology'),('Other');

ALTER TABLE company ADD business_category_id BIGINT NULL, ADD FOREIGN KEY (business_category_id) REFERENCES business_category(id);
ALTER TABLE tenant ADD platform BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE app_user ADD username VARCHAR(60) NULL, ADD system_owner BOOLEAN NOT NULL DEFAULT FALSE,
  ADD theme VARCHAR(10) NOT NULL DEFAULT 'light', ADD last_login_at DATETIME(6) NULL, ADD UNIQUE KEY uk_username (username);
ALTER TABLE user_session ADD impersonator_id BIGINT NULL;

CALL add_base('tenant'); CALL add_base('company'); CALL add_base('branch'); CALL add_base('app_user');
CALL add_base('role'); CALL add_base('user_branch_access'); CALL add_base('section_module'); CALL add_base('system_module');
CALL add_base('sub_module'); CALL add_base('system_action'); CALL add_base('permission'); CALL add_base('role_permission');
CALL add_base('role_menu'); CALL add_base('currency'); CALL add_base('business_category');
DROP PROCEDURE add_base;
