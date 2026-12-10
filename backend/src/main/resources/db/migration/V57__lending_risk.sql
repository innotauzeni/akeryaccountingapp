-- Lending for many branches: who looks after each loan, a snapshot of where every loan stands (so reports stay fast with
-- tens of thousands of loans), follow-up notes, provisioning, write-offs and recoveries.
ALTER TABLE loan_application ADD COLUMN officer_id BIGINT NULL, MODIFY COLUMN status VARCHAR(14) NOT NULL;
ALTER TABLE loan_application ADD KEY ix_loan_officer (company_id, officer_id), ADD KEY ix_loan_status (company_id, branch_id, status);

CREATE TABLE loan_snapshot (
  application_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  officer_id BIGINT NULL, product_id BIGINT NOT NULL, as_of DATE NOT NULL,
  principal DECIMAL(19,4) NOT NULL, interest DECIMAL(19,4) NOT NULL, penalty DECIMAL(19,4) NOT NULL, arrears DECIMAL(19,4) NOT NULL,
  base_principal DECIMAL(19,4) NOT NULL, base_arrears DECIMAL(19,4) NOT NULL, days_in_arrears INT NOT NULL, bucket VARCHAR(8) NOT NULL,
  KEY ix_snap_company (company_id, branch_id, bucket), KEY ix_snap_officer (company_id, officer_id)
);
CREATE TABLE loan_followup (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, application_id BIGINT NOT NULL, user_id BIGINT NOT NULL, user_name VARCHAR(150) NOT NULL,
  note VARCHAR(500) NOT NULL, promise_date DATE NULL, promise_amount DECIMAL(19,4) NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_followup (application_id, id)
);
CREATE TABLE loan_provision_rate (
  company_id BIGINT NOT NULL, bucket VARCHAR(8) NOT NULL, tenant_id BIGINT NOT NULL, rate DECIMAL(7,3) NOT NULL, PRIMARY KEY (company_id, bucket)
);
CREATE TABLE loan_provision_run (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL, run_date DATE NOT NULL,
  required DECIMAL(19,4) NOT NULL, previous DECIMAL(19,4) NOT NULL, adjustment DECIMAL(19,4) NOT NULL, journal_id BIGINT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  KEY ix_prov_run (company_id, run_date)
);
CREATE TABLE loan_writeoff (
  application_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, written_off_on DATE NOT NULL, principal DECIMAL(19,4) NOT NULL, base_principal DECIMAL(19,4) NOT NULL,
  from_allowance DECIMAL(19,4) NOT NULL, note VARCHAR(250), journal_id BIGINT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL
);
CREATE TABLE loan_recovery (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, application_id BIGINT NOT NULL, recovered_on DATE NOT NULL, amount DECIMAL(19,4) NOT NULL,
  base_amount DECIMAL(19,4) NOT NULL, account_id BIGINT NOT NULL, reference VARCHAR(60), journal_id BIGINT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  KEY ix_recovery (application_id)
);
-- The loans already captured are looked after by whoever captured them.
UPDATE loan_application a SET officer_id = (SELECT u.id FROM app_user u WHERE u.email = a.created_by AND u.tenant_id = a.tenant_id LIMIT 1) WHERE officer_id IS NULL;

-- Accounts for the allowance, its cost and money recovered after write-off
INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('1365','Loan loss allowance','ASSET','1000',TRUE,'Current assets'),
('6850','Loan loss expense','EXPENSE','6000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '6500') x)),
('4875','Bad debts recovered','INCOME','4000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '4900') x));
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t
JOIN account s ON s.code = CASE t.code WHEN '1365' THEN '1400' WHEN '6850' THEN '6500' ELSE '4900' END AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code IN ('1365','6850','4875') AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES
('LENDING_ALLOWANCE','Loan loss allowance','1365',38),('LENDING_PROVISION','Loan loss expense','6850',39),('LENDING_RECOVERY','Bad debts recovered','4875',40);

-- Portfolio risk screen and its permissions
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'LON.RISK', 'Portfolio Risk', '/lending/risk', s.sort_order + 1, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'LON.PORTFOLIO';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('LON.RISK','VIEW,CREATE,POST,EXPORT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- Whoever already saw the portfolio sees the risk report; whoever took repayments records follow-ups; whoever paid loans out may provide and write off
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'LON.PORTFOLIO.VIEW'
JOIN permission n ON n.name IN ('LON.RISK.VIEW','LON.RISK.EXPORT') WHERE NOT rp.is_deleted;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'LON.REPAYMENT.CREATE'
JOIN permission n ON n.name = 'LON.RISK.CREATE' WHERE NOT rp.is_deleted;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'LON.DISBURSE.POST'
JOIN permission n ON n.name = 'LON.RISK.POST' WHERE NOT rp.is_deleted;
