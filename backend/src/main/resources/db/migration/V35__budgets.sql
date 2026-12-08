-- A year of monthly figures per account, for the whole company or one branch or cost centre. Base currency.
CREATE TABLE budget (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NULL, cost_centre_id BIGINT NULL,
  name VARCHAR(100) NOT NULL, start_date DATE NOT NULL, status VARCHAR(10) NOT NULL DEFAULT 'DRAFT',
  approved_by VARCHAR(190), approved_at DATETIME(6), created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uk_budget (company_id, name), FOREIGN KEY (company_id) REFERENCES company(id), FOREIGN KEY (branch_id) REFERENCES branch(id),
  FOREIGN KEY (cost_centre_id) REFERENCES cost_centre(id)
);
CREATE TABLE budget_line (
  budget_id BIGINT NOT NULL, account_id BIGINT NOT NULL, month_no TINYINT NOT NULL, amount DECIMAL(19,4) NOT NULL,
  PRIMARY KEY (budget_id, account_id, month_no),
  FOREIGN KEY (budget_id) REFERENCES budget(id) ON DELETE CASCADE, FOREIGN KEY (account_id) REFERENCES account(id)
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'FIN.BUDGET', 'Budgets', '/accounting/budgets', s.sort_order, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'FIN.RATE';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'RPT.BUDGET', 'Budget vs Actual', '/reports/budget', s.sort_order + 1, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'RPT.TRIAL';

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('FIN.BUDGET','VIEW,CREATE,EDIT,DELETE,APPROVE'), ('RPT.BUDGET','VIEW,EXPORT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
