-- Lending authority and life of a loan: limits for each branch, referral to head office, rescheduling, penalty waivers,
-- moving a loan to another branch, and groups of borrowers.
CREATE TABLE loan_limit (
  company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL DEFAULT 0, tenant_id BIGINT NOT NULL,
  max_loan DECIMAL(19,4) NULL, max_portfolio DECIMAL(19,4) NULL, max_client_exposure DECIMAL(19,4) NULL,
  max_client_loans INT NULL, max_reschedules INT NULL,
  PRIMARY KEY (company_id, branch_id)
);
ALTER TABLE loan_application
  ADD COLUMN ho_approved TINYINT(1) NOT NULL DEFAULT 0, ADD COLUMN ho_by VARCHAR(190) NULL, ADD COLUMN ho_note VARCHAR(250) NULL,
  ADD COLUMN reschedule_count INT NOT NULL DEFAULT 0, ADD COLUMN group_id BIGINT NULL, ADD KEY ix_loan_group (company_id, group_id);

CREATE TABLE loan_reschedule (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, application_id BIGINT NOT NULL, rescheduled_on DATE NOT NULL,
  reason VARCHAR(250) NOT NULL, old_state JSON NOT NULL, first_new_no INT NOT NULL, principal DECIMAL(19,4) NOT NULL, instalments INT NOT NULL,
  interest_rate DECIMAL(9,4) NOT NULL, carried_interest DECIMAL(19,4) NOT NULL, carried_penalty DECIMAL(19,4) NOT NULL, waived_penalty DECIMAL(19,4) NOT NULL,
  undone TINYINT(1) NOT NULL DEFAULT 0, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_resched (application_id, id)
);
CREATE TABLE loan_transfer (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, application_id BIGINT NOT NULL, from_branch BIGINT NOT NULL, to_branch BIGINT NOT NULL,
  transferred_on DATE NOT NULL, base_amount DECIMAL(19,4) NOT NULL, note VARCHAR(250), journal_out BIGINT NULL, journal_in BIGINT NULL,
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_transfer (application_id, id)
);
CREATE TABLE loan_waiver (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, application_id BIGINT NOT NULL, waived_on DATE NOT NULL, amount DECIMAL(19,4) NOT NULL,
  note VARCHAR(250), created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_waiver (application_id)
);
CREATE TABLE loan_group (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL, name VARCHAR(120) NOT NULL,
  officer_id BIGINT NULL, meeting_day VARCHAR(12) NULL, notes VARCHAR(250), status VARCHAR(8) NOT NULL DEFAULT 'ACTIVE',
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, UNIQUE KEY uk_group_name (company_id, name), KEY ix_group_branch (company_id, branch_id)
);
CREATE TABLE loan_group_member (
  group_id BIGINT NOT NULL, client_id BIGINT NOT NULL, tenant_id BIGINT NOT NULL, role VARCHAR(8) NOT NULL DEFAULT 'MEMBER', joined_on DATE NOT NULL,
  PRIMARY KEY (group_id, client_id), KEY ix_member_client (client_id)
);

-- Screens and permissions
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'LON.LIMIT', 'Lending Limits', '/lending/limits', s.sort_order + 1, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'LON.RISK';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'LON.GROUP', 'Borrower Groups', '/lending/groups', s.sort_order + 2, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'LON.RISK';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('LON.LIMIT','VIEW,EDIT,APPROVE'),('LON.GROUP','VIEW,CREATE,EDIT,DELETE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- Rescheduling and waiving penalties sit with the applications
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, 'LON.APPLICATION.POST', 'Reschedule loans and waive penalties', m.name, UUID(), NOW(6)
FROM sub_module s JOIN system_action a ON a.code = 'POST' JOIN system_module m ON m.id = s.module_id WHERE s.code = 'LON.APPLICATION';
-- Whoever sees applications sees limits and groups; whoever pays loans out may reschedule; whoever manages roles may set limits and decide referrals
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'LON.APPLICATION.VIEW'
JOIN permission n ON n.name IN ('LON.LIMIT.VIEW','LON.GROUP.VIEW') WHERE NOT rp.is_deleted;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'LON.APPLICATION.CREATE'
JOIN permission n ON n.name IN ('LON.GROUP.CREATE','LON.GROUP.EDIT') WHERE NOT rp.is_deleted;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'LON.DISBURSE.POST'
JOIN permission n ON n.name = 'LON.APPLICATION.POST' WHERE NOT rp.is_deleted;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'SEC.ROLE.EDIT'
JOIN permission n ON n.name IN ('LON.LIMIT.EDIT','LON.LIMIT.APPROVE','LON.GROUP.DELETE') WHERE NOT rp.is_deleted;
