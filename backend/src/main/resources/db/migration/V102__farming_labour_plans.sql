-- Farming, part two: casual labour with wages, planned work, family trees for animals, and screens for labour, workers and reports.
CREATE TABLE agr_worker (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(150) NOT NULL, id_number VARCHAR(40) NULL, phone VARCHAR(40) NULL,
    day_rate DECIMAL(19,4) NOT NULL DEFAULT 0, piece_unit VARCHAR(40) NULL, piece_rate DECIMAL(19,4) NOT NULL DEFAULT 0, active BOOLEAN NOT NULL DEFAULT TRUE, KEY ix_agr_worker (company_id)
);
CREATE TABLE agr_labour (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, crop_id BIGINT NOT NULL, worker_id BIGINT NOT NULL, work_date DATE NOT NULL, kind_code VARCHAR(40) NULL,
    days DECIMAL(6,2) NOT NULL DEFAULT 0, pieces DECIMAL(12,2) NOT NULL DEFAULT 0, rate DECIMAL(19,4) NOT NULL, amount DECIMAL(19,4) NOT NULL, notes VARCHAR(200) NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'DRAFT', journal_id BIGINT NULL, paid_journal_id BIGINT NULL, created_by VARCHAR(190) NOT NULL,
    KEY ix_agr_labour (company_id, work_date), KEY ix_agr_labour_crop (crop_id)
);
CREATE TABLE agr_task (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, crop_id BIGINT NOT NULL, due_on DATE NOT NULL, kind_code VARCHAR(40) NOT NULL, note VARCHAR(300) NULL, done_on DATE NULL, done_by VARCHAR(190) NULL,
    KEY ix_agr_task (crop_id, due_on)
);
ALTER TABLE agr_animal ADD COLUMN dam_id BIGINT NULL;
ALTER TABLE agr_animal_event ADD COLUMN product_qty DECIMAL(19,4) NULL;

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES ('2295','Farm wages not yet paid','LIABILITY','2000',1,NULL);
INSERT INTO posting_key (code, name, default_account_code, sort_order) VALUES ('AGR_WAGES','Farm wages not yet paid','2295',79);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'AGR.LABOUR' code, 'Farm Labour' name, '/farm/labour' route, 6 ord UNION ALL SELECT 'AGR.WORKER','Farm Workers','/m/agr-workers',7
      UNION ALL SELECT 'AGR.REPORT','Farm Reports','/farm/reports',8) x
WHERE m.code = 'AGR';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('AGR.LABOUR','VIEW,CREATE,EDIT'),('AGR.WORKER','VIEW,CREATE,EDIT'),('AGR.REPORT','VIEW');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id WHERE o.name = 'SEC.ROLE.CREATE' AND NOT rp.is_deleted) r
JOIN permission n ON n.name IN ('AGR.LABOUR.VIEW','AGR.LABOUR.CREATE','AGR.LABOUR.EDIT','AGR.WORKER.VIEW','AGR.WORKER.CREATE','AGR.WORKER.EDIT','AGR.REPORT.VIEW');
