-- Construction: jobs (on top of projects), bill of quantities, programme, variations, progress claims with retention,
-- workers and weekly timesheets, materials and plant to site, subcontractors, site diary and drawings.

CREATE TABLE con_job (
    project_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, type_code VARCHAR(40) NULL, site VARCHAR(200) NULL,
    manager VARCHAR(150) NULL, retention_pct DECIMAL(9,4) NOT NULL DEFAULT 0, retention_held DECIMAL(19,4) NOT NULL DEFAULT 0,
    created_at DATETIME(6) NOT NULL
);
CREATE TABLE con_boq (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, project_id BIGINT NOT NULL, section VARCHAR(100) NULL, description VARCHAR(250) NOT NULL, unit VARCHAR(20) NULL,
    quantity DECIMAL(19,4) NOT NULL, rate DECIMAL(19,4) NOT NULL, cost_rate DECIMAL(19,4) NOT NULL DEFAULT 0, category VARCHAR(12) NOT NULL,
    percent_done DECIMAL(9,4) NOT NULL DEFAULT 0, KEY ix_con_boq (project_id)
);
CREATE TABLE con_task (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, project_id BIGINT NOT NULL, name VARCHAR(150) NOT NULL, start_on DATE NOT NULL, end_on DATE NOT NULL,
    progress INT NOT NULL DEFAULT 0, responsible VARCHAR(150) NULL, KEY ix_con_task (project_id)
);
CREATE TABLE con_variation (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, project_id BIGINT NOT NULL, number INT NOT NULL, description VARCHAR(300) NOT NULL,
    amount DECIMAL(19,4) NOT NULL, cost DECIMAL(19,4) NOT NULL DEFAULT 0, days INT NOT NULL DEFAULT 0, status VARCHAR(10) NOT NULL, decided_by VARCHAR(190) NULL, KEY ix_con_var (project_id)
);
CREATE TABLE con_claim (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, project_id BIGINT NOT NULL, number INT NOT NULL, claim_date DATE NOT NULL, work_to_date DECIMAL(19,4) NOT NULL,
    this_claim DECIMAL(19,4) NOT NULL, retention DECIMAL(19,4) NOT NULL, kind VARCHAR(10) NOT NULL, invoice_id BIGINT NULL, KEY ix_con_claim (project_id)
);
CREATE TABLE con_worker (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(150) NOT NULL, trade_code VARCHAR(40) NULL,
    phone VARCHAR(40) NULL, id_number VARCHAR(40) NULL, hour_rate DECIMAL(19,4) NOT NULL, overtime_rate DECIMAL(19,4) NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
    KEY ix_con_worker (company_id)
);
CREATE TABLE con_time (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, project_id BIGINT NOT NULL, worker_id BIGINT NOT NULL, work_date DATE NOT NULL,
    hours DECIMAL(5,2) NOT NULL, overtime DECIMAL(5,2) NOT NULL DEFAULT 0, cost DECIMAL(19,4) NOT NULL, status VARCHAR(10) NOT NULL DEFAULT 'DRAFT',
    journal_id BIGINT NULL, paid_journal_id BIGINT NULL, UNIQUE KEY uq_con_time (project_id, worker_id, work_date)
);
CREATE TABLE con_issue (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, project_id BIGINT NOT NULL, kind VARCHAR(8) NOT NULL, issued_on DATE NOT NULL, product_id BIGINT NULL,
    description VARCHAR(200) NOT NULL, quantity DECIMAL(19,4) NOT NULL, amount DECIMAL(19,4) NOT NULL, journal_id BIGINT NULL, created_by VARCHAR(190) NOT NULL, KEY ix_con_issue (project_id)
);
CREATE TABLE con_sub (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, project_id BIGINT NOT NULL, supplier_id BIGINT NOT NULL, scope VARCHAR(300) NOT NULL, amount DECIMAL(19,4) NOT NULL,
    retention_pct DECIMAL(9,4) NOT NULL DEFAULT 0, claimed DECIMAL(19,4) NOT NULL DEFAULT 0, retention_held DECIMAL(19,4) NOT NULL DEFAULT 0, KEY ix_con_sub (project_id)
);
CREATE TABLE con_diary (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, project_id BIGINT NOT NULL, entry_date DATE NOT NULL, weather VARCHAR(100) NULL, workers INT NULL,
    work_done VARCHAR(1000) NOT NULL, delays VARCHAR(500) NULL, safety VARCHAR(500) NULL, visitors VARCHAR(300) NULL, written_by VARCHAR(190) NOT NULL,
    KEY ix_con_diary (project_id, entry_date)
);
CREATE TABLE con_file (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, project_id BIGINT NOT NULL, kind VARCHAR(10) NOT NULL,
    file_id BIGINT NOT NULL, file_name VARCHAR(255) NOT NULL, note VARCHAR(200) NULL, uploaded_by VARCHAR(190) NOT NULL, uploaded_at DATETIME(6) NOT NULL, KEY ix_con_file (project_id)
);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('1385','Retentions owed to us','ASSET','1000',1,NULL), ('2292','Site wages not yet paid','LIABILITY','2000',1,NULL),
('2293','Retentions we hold for subcontractors','LIABILITY','2000',1,NULL), ('4160','Contract income','INCOME','4000',1,NULL),
('5300','Site labour','EXPENSE','5000',1,NULL), ('5310','Materials used on site','EXPENSE','5000',1,NULL), ('5320','Plant used on site','EXPENSE','5000',1,NULL),
('5325','Plant costs recovered from jobs','EXPENSE','5000',1,NULL), ('5330','Subcontractors','EXPENSE','5000',1,NULL);
INSERT INTO posting_key (code, name, default_account_code, sort_order) VALUES
('CON_INCOME','Contract income','4160',63), ('CON_RETENTION_OWED','Retentions owed to us','1385',64), ('CON_WAGES','Site wages not yet paid','2292',65),
('CON_LABOUR','Site labour','5300',66), ('CON_MATERIALS','Materials used on site','5310',67), ('CON_PLANT','Plant used on site','5320',68),
('CON_PLANT_RECOVERY','Plant costs recovered','5325',69), ('CON_SUBCONTRACT','Subcontractors','5330',70), ('CON_RETENTION_HELD','Retentions held for subcontractors','2293',71);

INSERT INTO system_module (section_id, code, name, icon, sort_order, uuid, created_at)
SELECT id, 'CON', 'Construction', 'building', 9, UUID(), NOW(6) FROM section_module WHERE code = 'FINANCE';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'CON.PROJECT' code, 'Projects and Job Costing' name, '/construction' route, 1 ord
      UNION ALL SELECT 'CON.SITE','Timesheets','/construction/timesheets',2 UNION ALL SELECT 'CON.WORKER','Site Workers','/m/con-workers',3
      UNION ALL SELECT 'CON.CLAIM','Claims and Certificates','/construction/claims',4 UNION ALL SELECT 'CON.LIST','Construction Lists','/m/construction-lists',5) x
WHERE m.code = 'CON';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('CON.PROJECT','VIEW,CREATE,EDIT'),('CON.SITE','VIEW,CREATE,EDIT'),('CON.WORKER','VIEW,CREATE,EDIT'),('CON.CLAIM','VIEW,CREATE'),('CON.LIST','VIEW,CREATE,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id WHERE o.name = 'SEC.ROLE.CREATE' AND NOT rp.is_deleted) r
JOIN permission n ON n.name LIKE 'CON.%';
INSERT INTO billing_addon (code, name, monthly_price, description, active, module_code) VALUES
('MOD_CON','Construction module',45,'Projects, bill of quantities, timesheets, materials, subcontractors, claims and job costing',1,'CON');
