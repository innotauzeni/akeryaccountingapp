-- Licensing: what each organisation is allowed to use. A plan includes modules (or all of them), a number of users and branches; add-ons unlock one more module or give more users
-- and branches; a trial ends on a date. The first set of rules the system enforces: the menu and the API only offer the licensed modules, users and branches cannot be added past
-- the limit, and an organisation whose trial has ended or whose subscription is cancelled cannot work until the owner activates it again.
-- An organisation with no subscription, or a plan with "all modules" ticked, is not restricted, so nothing changes until the owner sets a plan.
ALTER TABLE billing_plan ADD COLUMN all_modules BOOLEAN NOT NULL DEFAULT TRUE;
CREATE TABLE billing_plan_module (
  plan_id BIGINT NOT NULL, module_code VARCHAR(10) NOT NULL, PRIMARY KEY (plan_id, module_code), FOREIGN KEY (plan_id) REFERENCES billing_plan(id)
);
ALTER TABLE billing_addon ADD COLUMN module_code VARCHAR(10) NULL;

-- organisations that already have a subscription when this update arrives keep working as they do now (nothing is switched off under them): the owner turns enforcement on for each when ready
ALTER TABLE tenant_subscription ADD COLUMN grandfathered BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE tenant_subscription SET grandfathered = TRUE;

-- what new sign-ups get: a free trial on a chosen plan (none chosen means no trial and no limits, as before)
CREATE TABLE billing_default (
  id TINYINT PRIMARY KEY, default_plan_id BIGINT NULL, trial_days INT NOT NULL DEFAULT 14, contact_text VARCHAR(300) NULL
);
INSERT INTO billing_default (id, default_plan_id, trial_days, contact_text) VALUES (1, NULL, 14, NULL);

-- an organisation asks for more users, a module or a different plan; the owner sees it, and approving it applies it
CREATE TABLE licence_request (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, kind VARCHAR(10) NOT NULL, module_code VARCHAR(10) NULL, quantity INT NULL, plan_id BIGINT NULL, note VARCHAR(300) NULL,
  status VARCHAR(8) NOT NULL DEFAULT 'OPEN', requested_by VARCHAR(190) NULL, requested_at DATETIME(6) NOT NULL, decided_by VARCHAR(190) NULL, decided_at DATETIME(6) NULL, decision_note VARCHAR(300) NULL,
  KEY ix_licence_request (status, requested_at), KEY ix_licence_request_tenant (tenant_id)
);

-- the three starting plans get the modules they were described with
UPDATE billing_plan SET all_modules = FALSE WHERE code IN ('STARTER', 'BUSINESS', 'LENDER');
INSERT INTO billing_plan_module (plan_id, module_code)
SELECT p.id, m.code FROM billing_plan p JOIN (SELECT 'BUSINESS' pc, 'APR' code UNION ALL SELECT 'BUSINESS','PAY' UNION ALL SELECT 'BUSINESS','FAS' UNION ALL SELECT 'BUSINESS','FIS'
  UNION ALL SELECT 'BUSINESS','CRM' UNION ALL SELECT 'BUSINESS','PRJ'
  UNION ALL SELECT 'LENDER','LON' UNION ALL SELECT 'LENDER','BDC' UNION ALL SELECT 'LENDER','PAY' UNION ALL SELECT 'LENDER','APR' UNION ALL SELECT 'LENDER','FAS' UNION ALL SELECT 'LENDER','FIS') m ON m.pc = p.code;

-- plans for the businesses this system is sold to; prices are starting points to test with real prospects
INSERT INTO billing_plan (code, name, monthly_price, setup_fee, included_users, included_branches, description, active, sort_order, included_storage_gb, storage_price_per_gb, all_modules) VALUES
('PROPERTY','Property manager',60,150,5,2,'Rental management with owner statements, maintenance and meters, plus the books',1,4,5,0.5,FALSE),
('TRANSPORT','Transport and fleet',90,250,8,3,'Fleet and logistics with trips, rate cards and tracking, plus the books and payroll',1,5,10,0.5,FALSE),
('SCHOOL','School',55,150,5,2,'School fees with term billing, arrears and SMS reminders, plus the books',1,6,5,0.5,FALSE),
('ENTERPRISE','Enterprise',300,1000,50,20,'Every module, many users and branches',1,7,100,0.4,TRUE);
INSERT INTO billing_plan_module (plan_id, module_code)
SELECT p.id, m.code FROM billing_plan p JOIN (SELECT 'PROPERTY' pc, 'REN' code UNION ALL SELECT 'PROPERTY','APR'
  UNION ALL SELECT 'TRANSPORT','FLT' UNION ALL SELECT 'TRANSPORT','TRN' UNION ALL SELECT 'TRANSPORT','APR' UNION ALL SELECT 'TRANSPORT','PAY' UNION ALL SELECT 'TRANSPORT','FAS'
  UNION ALL SELECT 'SCHOOL','SCH' UNION ALL SELECT 'SCHOOL','APR' UNION ALL SELECT 'SCHOOL','PAY') m ON m.pc = p.code;

-- each module can also be bought on its own as an add-on
UPDATE billing_addon SET module_code = 'LON' WHERE code = 'LOANS';
UPDATE billing_addon SET module_code = 'MFG' WHERE code = 'PRODUCTION';
UPDATE billing_addon SET module_code = 'PAY' WHERE code = 'PAYROLL';
INSERT INTO billing_addon (code, name, monthly_price, description, active, module_code) VALUES
('MOD_APR','Approvals module',10,'Approval rules and workflows',1,'APR'),
('MOD_CRM','CRM module',25,'Leads, pipeline, follow-ups, AI assistant',1,'CRM'),
('MOD_PRJ','Projects module',20,'Projects, tasks, time and billing',1,'PRJ'),
('MOD_FAS','Fixed assets module',15,'Assets and depreciation',1,'FAS'),
('MOD_FIS','Fiscalisation module',15,'ZIMRA fiscal devices and receipts',1,'FIS'),
('MOD_BDC','Bureau de change module',30,'Currency dealing and cash-ups',1,'BDC'),
('MOD_REN','Rental management module',30,'Properties, leases, owner statements',1,'REN'),
('MOD_FLT','Fleet module',25,'Vehicles, plans, fuel, tyres, inspections',1,'FLT'),
('MOD_TRN','Logistics module',35,'Jobs, trips, rate cards, tracking',1,'TRN'),
('MOD_SCH','School fees module',30,'Students, term billing, arrears',1,'SCH');

-- the owner's licensing console
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, 'PLT.LICENSING', 'Licensing', '/platform/licensing', 11, UUID(), NOW(6) FROM system_module m WHERE m.code = 'PLT';
CREATE TEMPORARY TABLE seed0 (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed0 VALUES ('PLT.LICENSING','VIEW,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed0 x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed0;

-- "My licence": who may see what they are licensed for, ask for more, and (in the owner's list) the licence usage of everyone
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, 'SET.LICENCE', 'My Licence', '/licence', 20, UUID(), NOW(6) FROM system_module m WHERE m.code = 'SET';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('SET.LICENCE','VIEW,CREATE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
CREATE TEMPORARY TABLE grant_map (src VARCHAR(60), dst VARCHAR(60));
INSERT INTO grant_map VALUES ('SET.GENERAL.VIEW','SET.LICENCE.VIEW'),('SET.GENERAL.EDIT','SET.LICENCE.CREATE');
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id, o.name src FROM role_permission rp JOIN permission o ON o.id = rp.permission_id AND o.name IN ('SET.GENERAL.VIEW','SET.GENERAL.EDIT') WHERE NOT rp.is_deleted) r
JOIN grant_map g ON g.src = r.src JOIN permission n ON n.name = g.dst;
DROP TEMPORARY TABLE grant_map;
