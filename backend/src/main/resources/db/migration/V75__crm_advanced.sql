-- CRM, advanced: notes on any lead, deal or customer, the history of each deal's stages (for cycle time and funnel), why deals were lost,
-- the next step on a deal, a link to its quotation, an overview page, and an AI assistant page with its own permission.
CREATE TABLE crm_note (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  lead_id BIGINT NULL, opportunity_id BIGINT NULL, party_id BIGINT NULL, body VARCHAR(2000) NOT NULL,
  created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_note_lead (lead_id, id), KEY ix_note_deal (opportunity_id, id), KEY ix_note_party (party_id, id), KEY ix_note_company (company_id, id),
  FOREIGN KEY (lead_id) REFERENCES crm_lead(id), FOREIGN KEY (opportunity_id) REFERENCES crm_opportunity(id), FOREIGN KEY (party_id) REFERENCES party(id)
);
CREATE TABLE crm_stage_history (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, opportunity_id BIGINT NOT NULL,
  from_stage VARCHAR(12) NULL, to_stage VARCHAR(12) NOT NULL, changed_by VARCHAR(190) NULL, changed_at DATETIME(6) NOT NULL,
  KEY ix_stage_deal (opportunity_id, id), KEY ix_stage_company (company_id, changed_at),
  FOREIGN KEY (opportunity_id) REFERENCES crm_opportunity(id)
);
-- deals that already exist start their history at the stage they are in now
INSERT INTO crm_stage_history (tenant_id, company_id, opportunity_id, from_stage, to_stage, changed_by, changed_at)
SELECT tenant_id, company_id, id, NULL, stage, owner, created_at FROM crm_opportunity;

ALTER TABLE crm_opportunity ADD COLUMN lost_reason VARCHAR(200) NULL, ADD COLUMN next_step VARCHAR(200) NULL, ADD COLUMN quotation_id BIGINT NULL;
ALTER TABLE ai_usage ADD COLUMN kind VARCHAR(12) NOT NULL DEFAULT 'DESIGN';

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'CRM' mc,'CRM.OVERVIEW' code,'Overview' name,'/crm/overview' route, 0 ord
      UNION ALL SELECT 'CRM','CRM.AI','AI Assistant','/crm/assistant',4) x ON x.mc = m.code;
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('CRM.OVERVIEW','VIEW'), ('CRM.AI','VIEW');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- whoever may see the pipeline may see the overview and use the AI assistant (an administrator can take the AI one away under Roles)
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT DISTINCT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'CRM.PIPELINE.VIEW' JOIN permission n ON n.name = 'CRM.OVERVIEW.VIEW' WHERE NOT rp.is_deleted;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT DISTINCT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'CRM.PIPELINE.VIEW' JOIN permission n ON n.name = 'CRM.AI.VIEW' WHERE NOT rp.is_deleted;
