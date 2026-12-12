-- Connect to any other system without writing code. A connector turns the JSON another system sends into calls to this system's own API
-- (customers, invoices, receipts and the rest), and a webhook can fetch the record that changed and reshape it into the JSON the other system expects.
CREATE TABLE integration_connector (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NULL, name VARCHAR(80) NOT NULL,
  description VARCHAR(300) NULL, spec MEDIUMTEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE, created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL, updated_at DATETIME(6) NULL,
  KEY ix_connector_company (company_id, tenant_id)
);
CREATE TABLE integration_inbound_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, connector_id BIGINT NOT NULL, tenant_id BIGINT NOT NULL, ext_key VARCHAR(150) NULL, claim_key VARCHAR(150) NULL,
  status VARCHAR(10) NOT NULL, result MEDIUMTEXT NULL, error VARCHAR(500) NULL, created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_inbound_claim (connector_id, claim_key), KEY ix_inbound_connector (connector_id, id)
);
ALTER TABLE webhook ADD COLUMN fetch_path VARCHAR(300) NULL, ADD COLUMN fetch_key_cipher TEXT NULL, ADD COLUMN template MEDIUMTEXT NULL;

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, 'SET.CONNECTOR', 'Connectors', '/integrations/connectors', 19, UUID(), NOW(6) FROM system_module m WHERE m.code = 'SET';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('SET.CONNECTOR','VIEW,CREATE,EDIT,DELETE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- whoever may manage webhooks may manage connectors, with the same actions
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT DISTINCT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name LIKE 'SET.WEBHOOK.%'
JOIN permission n ON n.name = REPLACE(o.name, 'SET.WEBHOOK.', 'SET.CONNECTOR.') WHERE NOT rp.is_deleted;
