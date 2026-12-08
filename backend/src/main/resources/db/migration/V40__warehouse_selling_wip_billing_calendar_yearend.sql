-- Sell and receive from a chosen warehouse.
ALTER TABLE stock_movement ADD warehouse_id BIGINT NULL;
ALTER TABLE trade_document ADD warehouse_id BIGINT NULL, ADD FOREIGN KEY (warehouse_id) REFERENCES warehouse(id);
ALTER TABLE pos_till ADD warehouse_id BIGINT NULL, ADD FOREIGN KEY (warehouse_id) REFERENCES warehouse(id);

-- Work in progress and scheduling.
CREATE TABLE mfg_work_centre (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(100) NOT NULL,
  hours_per_day DECIMAL(5,2) NOT NULL, weekends BOOLEAN NOT NULL DEFAULT FALSE, active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uk_work_centre (company_id, name)
);
ALTER TABLE mfg_bom ADD work_centre_id BIGINT NULL, ADD hours DECIMAL(9,2) NOT NULL DEFAULT 0, ADD FOREIGN KEY (work_centre_id) REFERENCES mfg_work_centre(id);
ALTER TABLE mfg_order ADD work_centre_id BIGINT NULL, ADD hours DECIMAL(9,2) NOT NULL DEFAULT 0, ADD scheduled_start DATE NULL, ADD scheduled_end DATE NULL,
  ADD started_on DATE NULL, ADD start_journal_id BIGINT NULL, ADD FOREIGN KEY (work_centre_id) REFERENCES mfg_work_centre(id),
  ADD FOREIGN KEY (start_journal_id) REFERENCES journal(id);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category)
SELECT '1320', 'Work in progress', account_type, parent_code, TRUE, category FROM account_template WHERE code = '1300';
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, postable, category_id, uuid, created_at)
SELECT i.tenant_id, i.company_id, '1320', 'Work in progress', i.account_type, i.parent_id, TRUE, i.category_id, UUID(), NOW(6)
FROM account i WHERE i.code = '1300' AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = i.company_id AND x.code = '1320');
INSERT INTO posting_key VALUES ('MFG_WIP','Work in progress','1320',28);

-- Billing project time.
ALTER TABLE project ADD hourly_rate DECIMAL(19,4) NOT NULL DEFAULT 0;
ALTER TABLE project_time ADD invoice_id BIGINT NULL, ADD FOREIGN KEY (invoice_id) REFERENCES trade_document(id);

-- A private calendar address per person and company.
CREATE TABLE crm_calendar_link (
  token_hash CHAR(64) PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, owner VARCHAR(190) NOT NULL,
  created_at DATETIME(6) NOT NULL, UNIQUE KEY uk_calendar_owner (company_id, owner)
);

ALTER TABLE fiscal_year ADD closed_at DATETIME(6) NULL, ADD closed_by VARCHAR(190) NULL, ADD result DECIMAL(19,4) NULL;

CREATE TABLE recurring_journal (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  name VARCHAR(100) NOT NULL, source_journal_id BIGINT NOT NULL, frequency VARCHAR(10) NOT NULL, next_date DATE NOT NULL,
  end_date DATE NULL, auto_post BOOLEAN NOT NULL DEFAULT FALSE, active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uk_recurring (company_id, name), FOREIGN KEY (source_journal_id) REFERENCES journal(id)
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,group_name,uuid,created_at)
SELECT s.module_id, x.code, x.name, x.route, s.sort_order, s.group_name, UUID(), NOW(6) FROM sub_module s
JOIN (SELECT 'FIN.PERIOD' beside, 'FIN.YEAREND' code, 'Year End' name, '/accounting/year-end' route
      UNION ALL SELECT 'FIN.JOURNAL','FIN.RECUR','Recurring Journals','/accounting/recurring'
      UNION ALL SELECT 'RPT.TRIAL','RPT.CASHFLOW','Cash Flow','/reports/cash-flow') x ON s.code = x.beside;
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, 'MFG.SCHEDULE', 'Schedule', '/manufacturing/schedule', 3, UUID(), NOW(6) FROM system_module m WHERE m.code = 'MFG';

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('FIN.YEAREND','VIEW,POST,REVERSE'), ('FIN.RECUR','VIEW,CREATE,EDIT'), ('RPT.CASHFLOW','VIEW,EXPORT'), ('MFG.SCHEDULE','VIEW,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
