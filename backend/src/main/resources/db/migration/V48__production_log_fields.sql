-- Continuous production (mining, quarrying, farming): a log of what each shift or day produced, and fields each company
-- defines for itself (grade, moisture, assay, carcass weight...) on production orders, log entries and batches.
INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES
('PRODUCTION_LOG','Production log entry','PL/{BRANCH}/{YYYY}/{SEQ:5}','YEAR',NULL,NULL);

CREATE TABLE field_definition (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  applies_to VARCHAR(6) NOT NULL, label VARCHAR(80) NOT NULL, data_type VARCHAR(6) NOT NULL, options VARCHAR(500),
  required TINYINT(1) NOT NULL DEFAULT 0, active TINYINT(1) NOT NULL DEFAULT 1, sort_order INT NOT NULL DEFAULT 0,
  UNIQUE KEY uk_field (company_id, applies_to, label)
);
CREATE TABLE field_value (
  entity_type VARCHAR(6) NOT NULL, entity_id BIGINT NOT NULL, field_id BIGINT NOT NULL, value VARCHAR(250) NOT NULL,
  PRIMARY KEY (entity_type, entity_id, field_id), FOREIGN KEY (field_id) REFERENCES field_definition(id)
);

CREATE TABLE prod_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  log_number VARCHAR(60) NOT NULL, log_date DATE NOT NULL, shift VARCHAR(30), work_centre_id BIGINT NULL, product_id BIGINT NOT NULL,
  quantity DECIMAL(19,4) NOT NULL, hours_run DECIMAL(9,2) NOT NULL DEFAULT 0, downtime_hours DECIMAL(9,2) NOT NULL DEFAULT 0,
  conversion_rate DECIMAL(19,4) NOT NULL DEFAULT 0, input_cost DECIMAL(19,4) NOT NULL DEFAULT 0, value DECIMAL(19,4) NOT NULL DEFAULT 0,
  notes VARCHAR(250), status VARCHAR(10) NOT NULL DEFAULT 'POSTED', journal_id BIGINT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uk_log_number (company_id, log_number), KEY ix_log (company_id, log_date)
);
CREATE TABLE prod_log_input (
  log_id BIGINT NOT NULL, product_id BIGINT NOT NULL, quantity DECIMAL(19,4) NOT NULL, cost DECIMAL(19,4) NOT NULL,
  KEY ix_log_input (log_id), FOREIGN KEY (log_id) REFERENCES prod_log(id)
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, x.code, x.name, x.route, s.sort_order + 1, UUID(), NOW(6) FROM sub_module s
JOIN (SELECT 'MFG.LOG' code, 'Production Log' name, '/manufacturing/log' route UNION ALL SELECT 'MFG.FIELDS', 'Production Fields', '/manufacturing/fields') x
WHERE s.code = 'MFG.REPORT';

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('MFG.LOG','VIEW,CREATE,REVERSE,EXPORT'), ('MFG.FIELDS','VIEW,CREATE,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
