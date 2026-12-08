-- Print designs. document_type '*' covers every document that has no design of its own.
CREATE TABLE document_template (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(80) NOT NULL,
  document_type VARCHAR(30) NOT NULL, is_default BOOLEAN NOT NULL DEFAULT FALSE, spec MEDIUMTEXT NOT NULL,
  updated_by VARCHAR(190), updated_at DATETIME(6) NOT NULL,
  UNIQUE KEY uk_template (company_id, name), FOREIGN KEY (company_id) REFERENCES company(id)
);
-- One row, set by the system owner.
CREATE TABLE ai_config (id TINYINT PRIMARY KEY, key_cipher VARCHAR(600), model VARCHAR(60) NOT NULL, enabled BOOLEAN NOT NULL);
CREATE TABLE ai_usage (id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, created_at DATETIME(6) NOT NULL, KEY ix_ai_usage (tenant_id, created_at));

-- Proforma invoices share the quotation table; nothing is posted.
ALTER TABLE sales_order MODIFY kind VARCHAR(10) NOT NULL;
INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES
('SALES_PROFORMA','Proforma invoice','PRO/{BRANCH}/{YYYY}/{SEQ:5}','YEAR',NULL,NULL);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, 'AR.PROFORMA', 'Proforma Invoices', '/sales/proformas', 0, UUID(), NOW(6) FROM system_module m WHERE m.code = 'AR';
-- Beside General Settings, whichever menu that is under.
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'SET.TEMPLATE', 'Document Designer', '/settings/templates', s.sort_order, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'SET.GENERAL';

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('AR.PROFORMA','VIEW,CREATE,EDIT,DELETE,POST,REVERSE,PRINT'), ('SET.TEMPLATE','VIEW,CREATE,EDIT,DELETE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
