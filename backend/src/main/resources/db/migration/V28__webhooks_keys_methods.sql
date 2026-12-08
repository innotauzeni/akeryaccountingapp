CREATE TABLE webhook (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(80) NOT NULL,
  url VARCHAR(500) NOT NULL, secret_cipher VARCHAR(500) NOT NULL, events VARCHAR(1000) NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_webhook (company_id, active)
);
-- Written in the same transaction as the change itself, then sent by a background job.
CREATE TABLE webhook_delivery (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, webhook_id BIGINT NOT NULL, event VARCHAR(80) NOT NULL, payload TEXT NOT NULL,
  status VARCHAR(10) NOT NULL, attempts INT NOT NULL DEFAULT 0, response_code INT NULL, error VARCHAR(300) NULL,
  next_attempt_at DATETIME(6) NOT NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_delivery_due (status, next_attempt_at), FOREIGN KEY (webhook_id) REFERENCES webhook(id) ON DELETE CASCADE
);
CREATE TABLE api_key (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, user_id BIGINT NOT NULL,
  name VARCHAR(80) NOT NULL, prefix VARCHAR(12) NOT NULL, key_hash CHAR(64) NOT NULL, read_only BOOLEAN NOT NULL,
  expires_at DATETIME(6) NULL, last_used_at DATETIME(6) NULL, revoked_at DATETIME(6) NULL,
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, UNIQUE KEY uk_api_key (key_hash)
);
CREATE TABLE payment_method (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(60) NOT NULL,
  account_id BIGINT NULL, active BOOLEAN NOT NULL DEFAULT TRUE, UNIQUE KEY uk_payment_method (company_id, name)
);
ALTER TABLE payment ADD payment_method VARCHAR(60) NULL;

INSERT INTO setting_definition (setting_key, group_name, label, value_type, default_value, sort_order, options, help) VALUES
('accounting.requireCostCentre','Accounting','Require a cost centre on income and expense lines','BOOLEAN','false',70,NULL,
 'Applies to journals, invoices, bills and cash entries once you have at least one cost centre');

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'SET.WEBHOOK' code,'Webhooks' name,'/integrations/webhooks' route,20 ord
      UNION ALL SELECT 'SET.APIKEY','System Keys','/integrations/keys',21
      UNION ALL SELECT 'SET.PAYMETHOD','Payment Methods','/m/payment-methods',22) x ON m.code = 'SET';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('SET.WEBHOOK','VIEW,CREATE,EDIT,DELETE'),('SET.APIKEY','VIEW,CREATE,DELETE'),('SET.PAYMETHOD','VIEW,CREATE,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
