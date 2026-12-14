-- CRM for bigger sales teams: who may see whose leads and deals (own, my team's, everyone's), teams with leaders, monthly sales targets,
-- and a daily email to each salesperson about what is due.
CREATE TABLE crm_team (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(80) NOT NULL, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_crm_team (company_id, name)
);
CREATE TABLE crm_team_member (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, team_id BIGINT NOT NULL, email VARCHAR(190) NOT NULL, is_lead BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uq_crm_member (team_id, email), KEY ix_crm_member_email (tenant_id, email),
  FOREIGN KEY (team_id) REFERENCES crm_team(id) ON DELETE CASCADE
);
-- one target per person per month; an empty owner is the target for the whole company
CREATE TABLE crm_target (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, owner VARCHAR(190) NOT NULL DEFAULT '', month CHAR(7) NOT NULL,
  amount DECIMAL(19,4) NOT NULL, UNIQUE KEY uq_crm_target (company_id, owner, month)
);
CREATE TABLE crm_setting (
  company_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, digest_enabled BOOLEAN NOT NULL DEFAULT FALSE, updated_by VARCHAR(190) NULL, updated_at DATETIME(6) NULL
);
-- one digest per person per day, even if two servers or a restart try to send it twice
CREATE TABLE crm_digest_sent (
  company_id BIGINT NOT NULL, owner VARCHAR(190) NOT NULL, sent_on DATE NOT NULL, PRIMARY KEY (company_id, owner, sent_on)
);

-- two new ways to hold "view" on the pipeline: see everyone's, or see my team's. Without either, a person sees only their own.
INSERT INTO system_action (code, name, sort_order, uuid, created_at, sentence)
SELECT 'VIEW_ALL', 'See everyone''s', 20, UUID(), NOW(6), 'See what everyone has in {screen}, not just your own' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM system_action WHERE code = 'VIEW_ALL');
INSERT INTO system_action (code, name, sort_order, uuid, created_at, sentence)
SELECT 'VIEW_TEAM', 'See my team''s', 21, UUID(), NOW(6), 'See what the people in the teams you lead have in {screen}' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM system_action WHERE code = 'VIEW_TEAM');

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'CRM' mc,'CRM.TEAM' code,'Teams and Targets' name,'/crm/team' route, 5 ord) x ON x.mc = m.code;
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('CRM.PIPELINE','VIEW_ALL,VIEW_TEAM'), ('CRM.TEAM','VIEW,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;

-- A grant is made once per role: DISTINCT must not see the UUID, so the roles are picked first.
-- nothing changes for anyone today: everyone who could see sales still sees everyone's. Take it away under Roles to limit a role.
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id
      AND o.name IN ('CRM.PIPELINE.VIEW', 'CRM.LEAD.VIEW', 'CRM.ACTIVITY.VIEW', 'CRM.OVERVIEW.VIEW') WHERE NOT rp.is_deleted) r
JOIN permission n ON n.name = 'CRM.PIPELINE.VIEW_ALL';
-- whoever can see the pipeline may see teams and targets; whoever may edit it may set them up
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id AND o.name = 'CRM.PIPELINE.VIEW' WHERE NOT rp.is_deleted) r
JOIN permission n ON n.name = 'CRM.TEAM.VIEW';
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id AND o.name = 'CRM.PIPELINE.EDIT' WHERE NOT rp.is_deleted) r
JOIN permission n ON n.name = 'CRM.TEAM.EDIT';
