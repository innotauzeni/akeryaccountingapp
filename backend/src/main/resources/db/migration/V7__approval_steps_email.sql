-- Approval rules: priority, description, fallback rule, organisation-wide scope, and named steps with several approvers.
ALTER TABLE approval_rule MODIFY company_id BIGINT NULL,
  ADD priority INT NOT NULL DEFAULT 100, ADD description VARCHAR(250) NULL, ADD default_rule BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE approval_level ADD name VARCHAR(80) NOT NULL DEFAULT 'Approval', ADD approver_type VARCHAR(5) NOT NULL DEFAULT 'ROLE',
  ADD allow_self BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE approval_step ADD name VARCHAR(80) NOT NULL DEFAULT 'Approval', ADD approver_type VARCHAR(5) NOT NULL DEFAULT 'ROLE',
  ADD allow_self BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE approval_level_approver (
  level_id BIGINT NOT NULL, approver_id BIGINT NOT NULL, PRIMARY KEY (level_id, approver_id),
  FOREIGN KEY (level_id) REFERENCES approval_level(id) ON DELETE CASCADE
);
CREATE TABLE approval_step_approver (
  step_id BIGINT NOT NULL, approver_id BIGINT NOT NULL, PRIMARY KEY (step_id, approver_id),
  FOREIGN KEY (step_id) REFERENCES approval_step(id) ON DELETE CASCADE
);
INSERT INTO approval_level_approver SELECT id, role_id FROM approval_level;
INSERT INTO approval_step_approver SELECT id, role_id FROM approval_step;
UPDATE approval_level l JOIN approval_rule r ON r.id = l.rule_id SET l.allow_self = r.allow_self, l.name = CONCAT('Level ', l.level_no);
UPDATE approval_step s JOIN approval_request r ON r.id = s.request_id SET s.allow_self = r.allow_self, s.name = CONCAT('Level ', s.level_no);
ALTER TABLE approval_level DROP FOREIGN KEY approval_level_ibfk_2;
ALTER TABLE approval_level DROP COLUMN role_id;
ALTER TABLE approval_step DROP COLUMN role_id;
ALTER TABLE approval_rule DROP COLUMN allow_self;
ALTER TABLE approval_request DROP COLUMN allow_self;

CREATE TABLE email_config (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  host VARCHAR(190) NOT NULL, port INT NOT NULL, security VARCHAR(10) NOT NULL, username VARCHAR(190),
  password_cipher VARCHAR(700), from_address VARCHAR(190) NOT NULL, from_name VARCHAR(100), notify_approvals BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE, updated_at DATETIME(6) NOT NULL,
  UNIQUE KEY uk_email (company_id), FOREIGN KEY (company_id) REFERENCES company(id)
);

ALTER TABLE product ADD country_of_origin VARCHAR(60) NULL;

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT id,'SET.EMAIL','Email Configuration','/email-settings',4,UUID(),NOW(6) FROM system_module WHERE code='SET';
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), 'Settings', UUID(), NOW(6)
FROM sub_module s JOIN system_action a ON a.code IN ('VIEW','EDIT') WHERE s.code='SET.EMAIL';
