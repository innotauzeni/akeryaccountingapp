-- CRM for big companies: a company can switch its AI off or limit it; lead scores are kept so a list of tens of thousands can be paged, filtered and sorted;
-- deals can hold products with prices and discounts, and a discount above the company's limit needs a manager's approval; leads can arrive by themselves from a
-- website form; and replies to emails sent to customers can be filed against them.
ALTER TABLE crm_setting
  ADD COLUMN ai_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN ai_per_hour INT NULL,
  ADD COLUMN max_discount DECIMAL(5,2) NULL;

ALTER TABLE crm_lead
  ADD COLUMN score SMALLINT NULL, ADD COLUMN grade VARCHAR(8) NULL, ADD COLUMN scored_at DATETIME(6) NULL,
  ADD KEY ix_lead_score (company_id, score), ADD KEY ix_lead_page (company_id, id), ADD KEY ix_lead_owner (company_id, owner);
ALTER TABLE crm_opportunity
  ADD COLUMN discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0, ADD COLUMN approval_status VARCHAR(10) NULL, ADD COLUMN approval_by VARCHAR(190) NULL,
  ADD COLUMN approval_at DATETIME(6) NULL, ADD COLUMN approval_note VARCHAR(300) NULL,
  ADD KEY ix_opp_owner (company_id, owner), ADD KEY ix_opp_closed (company_id, closed_at);
ALTER TABLE crm_activity ADD KEY ix_activity_owner (company_id, owner);

CREATE TABLE crm_opportunity_line (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, opportunity_id BIGINT NOT NULL, product_id BIGINT NULL,
  description VARCHAR(250) NOT NULL, quantity DECIMAL(14,4) NOT NULL, unit_price DECIMAL(16,4) NOT NULL, discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
  KEY ix_opp_line (opportunity_id), FOREIGN KEY (opportunity_id) REFERENCES crm_opportunity(id) ON DELETE CASCADE
);

-- a form on a website (or anywhere that can post to an address) that makes leads; the address holds a secret, of which only a fingerprint is kept
CREATE TABLE crm_capture (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(80) NOT NULL, source VARCHAR(60) NOT NULL,
  token_hash CHAR(64) NOT NULL, token_prefix VARCHAR(8) NOT NULL, team_id BIGINT NULL, owner VARCHAR(190) NULL, next_pick INT NOT NULL DEFAULT 0,
  thank_you_url VARCHAR(300) NULL, active BOOLEAN NOT NULL DEFAULT TRUE, leads INT NOT NULL DEFAULT 0, last_used_at DATETIME(6) NULL,
  created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_capture_token (token_hash), UNIQUE KEY uq_capture_name (company_id, name)
);
-- one address per company that mail providers can send incoming messages to
CREATE TABLE crm_inbound (
  company_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, token_hash CHAR(64) NOT NULL, token_prefix VARCHAR(8) NOT NULL, received INT NOT NULL DEFAULT 0,
  filed INT NOT NULL DEFAULT 0, last_used_at DATETIME(6) NULL, created_at DATETIME(6) NOT NULL, UNIQUE KEY uq_inbound_token (token_hash)
);
CREATE TABLE crm_email_seen (
  company_id BIGINT NOT NULL, message_hash CHAR(64) NOT NULL, seen_at DATETIME(6) NOT NULL, PRIMARY KEY (company_id, message_hash)
);

-- approving a discount over the limit: a new action on the pipeline, held by administrators (those who may edit roles)
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM sub_module s JOIN system_action a ON a.code = 'APPROVE' JOIN system_module m ON m.id = s.module_id WHERE s.code = 'CRM.PIPELINE';
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id AND o.name = 'SEC.ROLE.EDIT' WHERE NOT rp.is_deleted) r
JOIN permission n ON n.name = 'CRM.PIPELINE.APPROVE';
