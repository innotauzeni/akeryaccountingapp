-- SMS for reminders, receipts and messages to clients. The system owner connects gateways (Nhume, eSolutions, Twilio, Africa's Talking or any
-- other) and sells prepaid credits to organisations, one credit for each part (segment) of a message. Keys are stored encrypted.
CREATE TABLE sms_provider (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL, provider_type VARCHAR(20) NOT NULL, sender_id VARCHAR(20) NULL,
  settings JSON NULL, secrets_cipher TEXT NULL, cost_per_sms DECIMAL(10,4) NOT NULL DEFAULT 0,
  default_provider BOOLEAN NOT NULL DEFAULT FALSE, active BOOLEAN NOT NULL DEFAULT TRUE, created_at DATETIME(6) NOT NULL
);
CREATE TABLE tenant_sms (
  tenant_id BIGINT PRIMARY KEY, enabled BOOLEAN NOT NULL DEFAULT FALSE, provider_id BIGINT NULL, balance BIGINT NOT NULL DEFAULT 0,
  price_per_sms DECIMAL(10,4) NULL, sender_id VARCHAR(20) NULL
);
CREATE TABLE sms_credit (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, change_amount BIGINT NOT NULL, price DECIMAL(19,2) NULL, currency CHAR(3) NULL,
  note VARCHAR(200), created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_sms_credit (tenant_id, created_at)
);
CREATE TABLE sms_message (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NULL, to_number VARCHAR(20) NOT NULL,
  body VARCHAR(1600) NOT NULL, segments INT NOT NULL DEFAULT 1, status VARCHAR(12) NOT NULL, provider_id BIGINT NULL, provider_ref VARCHAR(100) NULL,
  error VARCHAR(300) NULL, purpose VARCHAR(20) NOT NULL DEFAULT 'MANUAL', entity_type VARCHAR(30) NULL, entity_id BIGINT NULL, dedupe_key VARCHAR(80) NULL,
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, updated_at DATETIME(6) NULL, delivered_at DATETIME(6) NULL,
  KEY ix_sms_tenant (tenant_id, id), KEY ix_sms_open (status, provider_id), UNIQUE KEY uq_sms_dedupe (tenant_id, dedupe_key)
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'PLT' mc,'PLT.SMS' code,'SMS Providers' name,'/platform/sms' route,12 ord
      UNION ALL SELECT 'PLT','PLT.SMSRESELL','SMS Reselling','/platform/sms-credits',13
      UNION ALL SELECT 'CUS','COM.SMS','SMS','/sms',6) x ON x.mc = m.code;
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('PLT.SMS','VIEW,EDIT'),('PLT.SMSRESELL','VIEW,EDIT'),('COM.SMS','VIEW,CREATE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- whoever may send bulk email, or add collection notes to late loans, may see and send SMS
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT DISTINCT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name IN ('COM.BULK.VIEW','LON.RISK.CREATE') JOIN permission n ON n.name = 'COM.SMS.VIEW' WHERE NOT rp.is_deleted;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT DISTINCT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name IN ('COM.BULK.CREATE','LON.RISK.CREATE') JOIN permission n ON n.name = 'COM.SMS.CREATE' WHERE NOT rp.is_deleted;

INSERT INTO setting_definition (setting_key, group_name, label, value_type, default_value, sort_order, options, help) VALUES
('sms.receipt','SMS','Send a receipt SMS when a repayment is recorded','BOOLEAN','false',10,NULL,'Needs SMS switched on for your organisation and credits left'),
('sms.disbursed','SMS','Send an SMS when a loan is paid out','BOOLEAN','false',11,NULL,'Tells the client the amount and when the first instalment is due'),
('sms.remindDaysBefore','SMS','Remind clients this many days before an instalment is due','TEXT','3,1',12,NULL,'Days separated by commas, for example 3,1. Leave empty for no reminders before the due date'),
('sms.remindDaysAfter','SMS','Remind clients this many days after a missed instalment','TEXT','1,7,14',13,NULL,'Days separated by commas, for example 1,7,14. Leave empty for no reminders after the due date'),
('sms.country','SMS','Country code for numbers that start with 0','TEXT','263',14,NULL,'263 for Zimbabwe. A number like 0771234567 becomes 263771234567'),
('sms.templateReceipt','SMS','Receipt message','TEXTAREA','Receipt {receipt}: {amount} received on {date} for loan {loan}. Balance {balance}. Thank you. {company}',20,NULL,'Words in braces are filled in: {name} {loan} {receipt} {amount} {date} {balance} {company}'),
('sms.templateDisbursed','SMS','Loan paid out message','TEXTAREA','Dear {name}, loan {loan} of {amount} has been paid out. First instalment is due on {due}. {company}',21,NULL,'Words in braces are filled in: {name} {loan} {amount} {due} {company}'),
('sms.templateBefore','SMS','Reminder before the due date','TEXTAREA','Dear {name}, your loan {loan} instalment of {amount} is due on {due}. {company}',22,NULL,'Words in braces are filled in: {name} {loan} {amount} {due} {days} {company}'),
('sms.templateAfter','SMS','Reminder after a missed instalment','TEXTAREA','Dear {name}, your loan {loan} is {days} days late: {amount} was due on {due}. Please pay today. {company}',23,NULL,'Words in braces are filled in: {name} {loan} {amount} {due} {days} {company}');
