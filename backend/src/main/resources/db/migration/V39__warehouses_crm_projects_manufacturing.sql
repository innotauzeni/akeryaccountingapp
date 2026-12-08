-- Warehouses: places within a branch. The branch's stock and its value stay as they were; this says where the goods are.
-- What is not recorded in a warehouse is in the branch's main store.
CREATE TABLE warehouse (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  code VARCHAR(20) NOT NULL, name VARCHAR(100) NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uk_warehouse (branch_id, code), FOREIGN KEY (branch_id) REFERENCES branch(id)
);
CREATE TABLE warehouse_stock (
  warehouse_id BIGINT NOT NULL, product_id BIGINT NOT NULL, quantity DECIMAL(19,4) NOT NULL DEFAULT 0, bin VARCHAR(40),
  PRIMARY KEY (warehouse_id, product_id), FOREIGN KEY (warehouse_id) REFERENCES warehouse(id), FOREIGN KEY (product_id) REFERENCES product(id)
);
CREATE TABLE warehouse_move (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  product_id BIGINT NOT NULL, from_warehouse_id BIGINT NULL, to_warehouse_id BIGINT NULL, quantity DECIMAL(19,4) NOT NULL,
  note VARCHAR(200), created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_move (branch_id, id)
);

-- CRM
CREATE TABLE crm_lead (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(150) NOT NULL,
  contact VARCHAR(150), phone VARCHAR(60), email VARCHAR(190), source VARCHAR(60), owner VARCHAR(190), status VARCHAR(10) NOT NULL,
  notes VARCHAR(1000), party_id BIGINT NULL, created_at DATETIME(6) NOT NULL, KEY ix_lead (company_id, status),
  FOREIGN KEY (party_id) REFERENCES party(id)
);
CREATE TABLE crm_opportunity (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, title VARCHAR(150) NOT NULL,
  lead_id BIGINT NULL, party_id BIGINT NULL, stage VARCHAR(12) NOT NULL, amount DECIMAL(19,4) NOT NULL, probability INT NOT NULL,
  expected_close DATE, owner VARCHAR(190), created_at DATETIME(6) NOT NULL, closed_at DATETIME(6), KEY ix_opportunity (company_id, stage),
  FOREIGN KEY (lead_id) REFERENCES crm_lead(id), FOREIGN KEY (party_id) REFERENCES party(id)
);
CREATE TABLE crm_activity (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, kind VARCHAR(10) NOT NULL,
  subject VARCHAR(200) NOT NULL, due_date DATE NOT NULL, done_at DATETIME(6), outcome VARCHAR(500), owner VARCHAR(190),
  lead_id BIGINT NULL, opportunity_id BIGINT NULL, party_id BIGINT NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_activity (company_id, done_at, due_date),
  FOREIGN KEY (lead_id) REFERENCES crm_lead(id), FOREIGN KEY (opportunity_id) REFERENCES crm_opportunity(id), FOREIGN KEY (party_id) REFERENCES party(id)
);

-- Projects. Each has its own cost centre, so anything tagged with it anywhere in the books counts towards the project.
CREATE TABLE project (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, code VARCHAR(20) NOT NULL,
  name VARCHAR(150) NOT NULL, party_id BIGINT NULL, cost_centre_id BIGINT NOT NULL, status VARCHAR(10) NOT NULL,
  start_date DATE, end_date DATE, contract_value DECIMAL(19,4) NOT NULL DEFAULT 0, cost_budget DECIMAL(19,4) NOT NULL DEFAULT 0,
  UNIQUE KEY uk_project (company_id, code), FOREIGN KEY (party_id) REFERENCES party(id), FOREIGN KEY (cost_centre_id) REFERENCES cost_centre(id)
);
CREATE TABLE project_task (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, project_id BIGINT NOT NULL, title VARCHAR(200) NOT NULL, assignee VARCHAR(150), due_date DATE,
  done BOOLEAN NOT NULL DEFAULT FALSE, FOREIGN KEY (project_id) REFERENCES project(id) ON DELETE CASCADE
);
CREATE TABLE project_time (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, project_id BIGINT NOT NULL, work_date DATE NOT NULL, person VARCHAR(150) NOT NULL,
  hours DECIMAL(9,2) NOT NULL, hourly_cost DECIMAL(19,4) NOT NULL, note VARCHAR(250),
  FOREIGN KEY (project_id) REFERENCES project(id) ON DELETE CASCADE
);

-- Manufacturing
CREATE TABLE mfg_bom (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(100) NOT NULL,
  product_id BIGINT NOT NULL, quantity DECIMAL(19,4) NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uk_bom (company_id, name), FOREIGN KEY (product_id) REFERENCES product(id)
);
CREATE TABLE mfg_bom_line (
  bom_id BIGINT NOT NULL, product_id BIGINT NOT NULL, quantity DECIMAL(19,4) NOT NULL, PRIMARY KEY (bom_id, product_id),
  FOREIGN KEY (bom_id) REFERENCES mfg_bom(id) ON DELETE CASCADE, FOREIGN KEY (product_id) REFERENCES product(id)
);
CREATE TABLE mfg_order (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  order_number VARCHAR(60) NOT NULL, bom_id BIGINT NOT NULL, quantity DECIMAL(19,4) NOT NULL, order_date DATE NOT NULL,
  status VARCHAR(10) NOT NULL, other_cost DECIMAL(19,4) NOT NULL DEFAULT 0, material_cost DECIMAL(19,4), completed_on DATE,
  journal_id BIGINT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  KEY ix_mfg_order (company_id, status), FOREIGN KEY (bom_id) REFERENCES mfg_bom(id), FOREIGN KEY (journal_id) REFERENCES journal(id)
);
INSERT INTO posting_key VALUES ('MFG_ABSORBED','Labour and overheads put into production','6900',27);
INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES
('PRODUCTION','Production order','MO/{BRANCH}/{YYYY}/{SEQ:5}','YEAR',NULL,NULL);

-- Menus
INSERT INTO system_module (section_id,code,name,icon,sort_order,uuid,created_at)
SELECT s.id, x.code, x.name, x.icon, x.ord, UUID(), NOW(6) FROM section_module s
JOIN (SELECT 'CRM' code,'CRM' name,'users' icon, 3 ord UNION ALL SELECT 'PRJ','Projects','briefcase',9 UNION ALL SELECT 'MFG','Manufacturing','box',9) x
WHERE s.code = 'FINANCE';

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT p.module_id, 'PRD.WAREHOUSE', 'Warehouses', '/stock/warehouses', p.sort_order, UUID(), NOW(6) FROM sub_module p WHERE p.code = 'PRD.PRODUCT';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'CRM' mc,'CRM.PIPELINE' code,'Pipeline' name,'/crm' route, 1 ord
      UNION ALL SELECT 'CRM','CRM.LEAD','Leads','/crm/leads',2
      UNION ALL SELECT 'CRM','CRM.ACTIVITY','Follow-ups','/crm/activities',3
      UNION ALL SELECT 'PRJ','PRJ.PROJECT','Projects','/projects',1
      UNION ALL SELECT 'MFG','MFG.BOM','Bills of Materials','/manufacturing/boms',1
      UNION ALL SELECT 'MFG','MFG.ORDER','Production Orders','/manufacturing/orders',2) x ON x.mc = m.code;

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('PRD.WAREHOUSE','VIEW,CREATE,EDIT'), ('CRM.PIPELINE','VIEW,CREATE,EDIT'), ('CRM.LEAD','VIEW,CREATE,EDIT'),
('CRM.ACTIVITY','VIEW,CREATE,EDIT'), ('PRJ.PROJECT','VIEW,CREATE,EDIT'), ('MFG.BOM','VIEW,CREATE,EDIT'), ('MFG.ORDER','VIEW,CREATE,POST,REVERSE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
