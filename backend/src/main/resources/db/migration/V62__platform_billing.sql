-- What the owner of the platform charges each organisation, what is owed, and what the platform costs to run. All amounts are in USD.
CREATE TABLE billing_plan (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, code VARCHAR(30) NOT NULL UNIQUE, name VARCHAR(80) NOT NULL, monthly_price DECIMAL(12,2) NOT NULL, setup_fee DECIMAL(12,2) NOT NULL DEFAULT 0,
  included_users INT NOT NULL DEFAULT 0, included_branches INT NOT NULL DEFAULT 0, description VARCHAR(300), active BOOLEAN NOT NULL DEFAULT TRUE, sort_order INT NOT NULL DEFAULT 0
);
CREATE TABLE billing_addon (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, code VARCHAR(30) NOT NULL UNIQUE, name VARCHAR(80) NOT NULL, monthly_price DECIMAL(12,2) NOT NULL, description VARCHAR(300), active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE tenant_subscription (
  tenant_id BIGINT PRIMARY KEY, plan_id BIGINT NULL, status VARCHAR(10) NOT NULL DEFAULT 'TRIAL', billing_cycle VARCHAR(8) NOT NULL DEFAULT 'MONTHLY',
  started_on DATE NULL, trial_ends_on DATE NULL, cancelled_on DATE NULL, price_override DECIMAL(12,2) NULL, discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0, notes VARCHAR(300),
  updated_at DATETIME(6) NOT NULL
);
CREATE TABLE tenant_subscription_addon (tenant_id BIGINT NOT NULL, addon_id BIGINT NOT NULL, quantity INT NOT NULL DEFAULT 1, PRIMARY KEY (tenant_id, addon_id));
CREATE TABLE billing_invoice (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, number VARCHAR(30) NULL, kind VARCHAR(12) NOT NULL, period VARCHAR(7) NULL, description VARCHAR(200) NOT NULL,
  amount DECIMAL(12,2) NOT NULL, status VARCHAR(6) NOT NULL DEFAULT 'OPEN', issued_on DATE NOT NULL, due_on DATE NOT NULL, paid_on DATE NULL, paid_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  method VARCHAR(30), reference VARCHAR(60), created_at DATETIME(6) NOT NULL, KEY ix_billing_tenant (tenant_id, status), KEY ix_billing_period (period)
);
CREATE TABLE platform_cost (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, category VARCHAR(30) NOT NULL, description VARCHAR(150) NOT NULL, amount DECIMAL(12,2) NOT NULL, cost_date DATE NOT NULL,
  recurring BOOLEAN NOT NULL DEFAULT FALSE, ends_on DATE NULL
);
-- Starting points to test with real prospects, not final prices
INSERT INTO billing_plan (code, name, monthly_price, setup_fee, included_users, included_branches, description, sort_order) VALUES
('STARTER','Starter',25,100,3,1,'One company, one branch, three users: books, sales, purchases, stock, cash',1),
('BUSINESS','Business',75,250,10,3,'Several branches and users: everything in Starter, payroll, approvals, reports',2),
('LENDER','Lender / Group',150,500,25,10,'Many branches: loan management, group reporting, limits and risk',3);
INSERT INTO billing_addon (code, name, monthly_price, description) VALUES
('LOANS','Loan management module',60,'Loans, risk, provisioning, groups'),
('PRODUCTION','Production module',50,'Recipes, batches, costing, planning'),
('PAYROLL','Payroll module',20,'PAYE, NSSA, ZIMDEF, payslips'),
('BRANCH','Extra branch',10,'Each branch above the plan'),
('USER','Extra user',3,'Each user above the plan'),
('SUPPORT','Support retainer',40,'Phone and WhatsApp support, month-end help');

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, 'PLT.BILLING', 'Subscriptions & Revenue', '/platform/billing', 10, UUID(), NOW(6) FROM system_module m WHERE m.code = 'PLT';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('PLT.BILLING','VIEW,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
