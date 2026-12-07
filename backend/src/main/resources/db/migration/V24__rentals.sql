CREATE TABLE rental_property (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  code VARCHAR(20) NOT NULL, name VARCHAR(120) NOT NULL, address VARCHAR(250), UNIQUE KEY uk_property (company_id, code)
);
CREATE TABLE rental_unit (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, property_id BIGINT NOT NULL, code VARCHAR(30) NOT NULL, description VARCHAR(150),
  currency_code CHAR(3) NOT NULL, asking_rent DECIMAL(19,4) NOT NULL, UNIQUE KEY uk_unit_code (property_id, code),
  FOREIGN KEY (property_id) REFERENCES rental_property(id)
);
CREATE TABLE rental_lease (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  number VARCHAR(60) NOT NULL, unit_id BIGINT NOT NULL, customer_id BIGINT NOT NULL, start_date DATE NOT NULL, end_date DATE NULL,
  rent DECIMAL(19,4) NOT NULL, currency_code CHAR(3) NOT NULL, frequency VARCHAR(10) NOT NULL, escalation_percent DECIMAL(9,4) NOT NULL,
  tax_code_id BIGINT NULL, deposit_required DECIMAL(19,4) NOT NULL, deposit_held DECIMAL(19,4) NOT NULL DEFAULT 0,
  deposit_base DECIMAL(19,4) NOT NULL DEFAULT 0, status VARCHAR(10) NOT NULL, notes VARCHAR(500),
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  FOREIGN KEY (unit_id) REFERENCES rental_unit(id), FOREIGN KEY (customer_id) REFERENCES party(id)
);
-- One row per billed period, so nobody is billed twice for the same month.
CREATE TABLE rental_charge (
  lease_id BIGINT NOT NULL, period_start DATE NOT NULL, period_end DATE NOT NULL, amount DECIMAL(19,4) NOT NULL, document_id BIGINT NOT NULL,
  PRIMARY KEY (lease_id, period_start), FOREIGN KEY (lease_id) REFERENCES rental_lease(id), FOREIGN KEY (document_id) REFERENCES trade_document(id)
);
CREATE TABLE rental_deposit (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, lease_id BIGINT NOT NULL, movement_date DATE NOT NULL, kind VARCHAR(8) NOT NULL,
  amount DECIMAL(19,4) NOT NULL, note VARCHAR(250), journal_id BIGINT NOT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  FOREIGN KEY (lease_id) REFERENCES rental_lease(id), FOREIGN KEY (journal_id) REFERENCES journal(id)
);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('2250','Tenant deposits','LIABILITY','2000',TRUE,'Current liabilities'),
('4890','Rental income','INCOME','4000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '4900') x));
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t
JOIN account s ON s.code = CASE t.code WHEN '2250' THEN '2200' ELSE '4900' END AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code IN ('2250','4890') AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES ('RENT_INCOME','Rental income','4890',26),('RENT_DEPOSIT','Tenant deposits held','2250',27);
INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES
('LEASE','Lease','LSE/{YYYY}/{SEQ:4}','YEAR',NULL,NULL);

INSERT INTO system_module (section_id, code, name, icon, sort_order, uuid, created_at)
SELECT id, 'REN', 'Rental Management', 'home', 6, UUID(), NOW(6) FROM section_module WHERE code = 'FINANCE';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'REN.PROPERTY' code,'Properties & Units' name,'/rentals/properties' route,1 ord
      UNION ALL SELECT 'REN.LEASE','Leases','/rentals/leases',2
      UNION ALL SELECT 'REN.BILLING','Rent Billing','/rentals/billing',3
      UNION ALL SELECT 'REN.ROLL','Rent Roll','/rentals/rent-roll',4) x ON m.code = 'REN';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('REN.PROPERTY','VIEW,CREATE,EDIT'),('REN.LEASE','VIEW,CREATE,POST,REVERSE,PRINT'),('REN.BILLING','VIEW,CREATE'),('REN.ROLL','VIEW,EXPORT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
