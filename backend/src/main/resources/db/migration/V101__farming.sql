-- Farming: fields, crops by season with their costs, spraying and waiting periods, harvests into stock, rainfall and livestock.
CREATE TABLE agr_field (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(100) NOT NULL, area_ha DECIMAL(12,2) NOT NULL,
    location VARCHAR(200) NULL, tenure_code VARCHAR(40) NULL, soil VARCHAR(100) NULL, notes VARCHAR(500) NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE KEY uq_agr_field (company_id, name)
);
CREATE TABLE agr_crop (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, code VARCHAR(20) NOT NULL, cost_centre_id BIGINT NOT NULL, field_id BIGINT NULL,
    crop_code VARCHAR(40) NOT NULL, variety VARCHAR(100) NULL, season VARCHAR(20) NOT NULL, area_ha DECIMAL(12,2) NOT NULL, planted_on DATE NULL, expected_harvest DATE NULL,
    expected_yield DECIMAL(19,4) NOT NULL DEFAULT 0, expected_price DECIMAL(19,4) NOT NULL DEFAULT 0, unit VARCHAR(40) NOT NULL DEFAULT 'kg', status VARCHAR(10) NOT NULL DEFAULT 'PLANNED',
    budget_inputs DECIMAL(19,4) NOT NULL DEFAULT 0, budget_labour DECIMAL(19,4) NOT NULL DEFAULT 0, budget_other DECIMAL(19,4) NOT NULL DEFAULT 0, notes VARCHAR(500) NULL,
    UNIQUE KEY uq_agr_crop (company_id, code), KEY ix_agr_crop (company_id, season)
);
CREATE TABLE agr_activity (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, crop_id BIGINT NOT NULL, activity_date DATE NOT NULL, kind_code VARCHAR(40) NOT NULL, description VARCHAR(300) NULL,
    category VARCHAR(10) NOT NULL, product_id BIGINT NULL, quantity DECIMAL(19,4) NOT NULL DEFAULT 0, amount DECIMAL(19,4) NOT NULL DEFAULT 0, wait_days INT NOT NULL DEFAULT 0,
    journal_id BIGINT NULL, created_by VARCHAR(190) NOT NULL, KEY ix_agr_activity (crop_id, activity_date)
);
CREATE TABLE agr_harvest (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, crop_id BIGINT NOT NULL, harvest_date DATE NOT NULL, quantity DECIMAL(19,4) NOT NULL, grade_code VARCHAR(40) NULL,
    unit_value DECIMAL(19,4) NOT NULL, value DECIMAL(19,4) NOT NULL, product_id BIGINT NULL, journal_id BIGINT NULL, notes VARCHAR(300) NULL, created_by VARCHAR(190) NOT NULL,
    KEY ix_agr_harvest (crop_id)
);
CREATE TABLE agr_rain (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, rain_date DATE NOT NULL, mm DECIMAL(7,1) NOT NULL, field_id BIGINT NULL,
    notes VARCHAR(200) NULL, KEY ix_agr_rain (company_id, rain_date)
);
CREATE TABLE agr_animal (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, tag VARCHAR(40) NOT NULL, species_code VARCHAR(40) NOT NULL, breed VARCHAR(100) NULL,
    sex VARCHAR(10) NULL, born_on DATE NULL, quantity INT NOT NULL DEFAULT 1, field_id BIGINT NULL, status VARCHAR(12) NOT NULL DEFAULT 'ACTIVE', acquired_on DATE NULL,
    source VARCHAR(150) NULL, notes VARCHAR(300) NULL, UNIQUE KEY uq_agr_animal (company_id, tag), KEY ix_agr_animal (company_id, species_code)
);
CREATE TABLE agr_animal_event (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, animal_id BIGINT NOT NULL, event_date DATE NOT NULL, kind_code VARCHAR(40) NOT NULL, weight_kg DECIMAL(9,2) NULL, quantity INT NOT NULL DEFAULT 0,
    product_id BIGINT NULL, amount DECIMAL(19,4) NOT NULL DEFAULT 0, next_due DATE NULL, notes VARCHAR(300) NULL, journal_id BIGINT NULL, created_by VARCHAR(190) NOT NULL,
    KEY ix_agr_event (animal_id, event_date), KEY ix_agr_due (next_due)
);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('4170','Value of crops harvested','INCOME','4000',1,NULL), ('4175','Livestock sales','INCOME','4000',1,NULL),
('5400','Farm inputs used','EXPENSE','5000',1,NULL), ('5410','Farm labour','EXPENSE','5000',1,NULL), ('5420','Other farm costs','EXPENSE','5000',1,NULL),
('5430','Livestock feed and health','EXPENSE','5000',1,NULL);
INSERT INTO posting_key (code, name, default_account_code, sort_order) VALUES
('AGR_HARVEST','Value of crops harvested','4170',73), ('AGR_LIVESTOCK_INCOME','Livestock sales','4175',74), ('AGR_INPUTS','Farm inputs used','5400',75),
('AGR_LABOUR','Farm labour','5410',76), ('AGR_OTHER','Other farm costs','5420',77), ('AGR_LIVESTOCK_COST','Livestock feed and health','5430',78);

INSERT INTO system_module (section_id, code, name, icon, sort_order, uuid, created_at)
SELECT id, 'AGR', 'Farming', 'leaf', 10, UUID(), NOW(6) FROM section_module WHERE code = 'FINANCE';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'AGR.CROP' code, 'Crops and Costs' name, '/farm' route, 1 ord
      UNION ALL SELECT 'AGR.LIVESTOCK','Livestock','/farm/livestock',2 UNION ALL SELECT 'AGR.FIELD','Fields','/m/agr-fields',3
      UNION ALL SELECT 'AGR.RAIN','Rainfall','/m/agr-rain',4 UNION ALL SELECT 'AGR.LIST','Farm Lists','/m/farm-lists',5) x
WHERE m.code = 'AGR';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('AGR.CROP','VIEW,CREATE,EDIT'),('AGR.LIVESTOCK','VIEW,CREATE,EDIT'),('AGR.FIELD','VIEW,CREATE,EDIT'),('AGR.RAIN','VIEW,CREATE,EDIT'),('AGR.LIST','VIEW,CREATE,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id WHERE o.name = 'SEC.ROLE.CREATE' AND NOT rp.is_deleted) r
JOIN permission n ON n.name LIKE 'AGR.%';
INSERT INTO billing_addon (code, name, monthly_price, description, active, module_code) VALUES
('MOD_AGR','Farming module',40,'Fields, crops by season, spraying records, harvests into stock, rainfall, livestock and cost per hectare',1,'AGR');
