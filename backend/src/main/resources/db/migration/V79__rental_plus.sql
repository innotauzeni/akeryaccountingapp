-- Rental management for agencies and landlords: property owners with a management fee and statements, maintenance requests, meters and utility billing,
-- recurring charges on a lease (service charge, security, garbage), and reports.
CREATE TABLE rental_owner (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(150) NOT NULL, phone VARCHAR(40) NULL, email VARCHAR(190) NULL,
  bank_details VARCHAR(250) NULL, fee_percent DECIMAL(5,2) NOT NULL DEFAULT 10, notes VARCHAR(500) NULL, active BOOLEAN NOT NULL DEFAULT TRUE, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_rental_owner (company_id, name)
);
ALTER TABLE rental_property ADD COLUMN owner_id BIGINT NULL, ADD KEY ix_property_owner (owner_id), ADD FOREIGN KEY (owner_id) REFERENCES rental_owner(id);
-- what was paid over to an owner for a period (a record; it does not post)
CREATE TABLE rental_owner_payout (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, owner_id BIGINT NOT NULL, period_from DATE NOT NULL, period_to DATE NOT NULL,
  currency_code CHAR(3) NOT NULL, collected DECIMAL(19,4) NOT NULL, fee DECIMAL(19,4) NOT NULL, maintenance DECIMAL(19,4) NOT NULL, net DECIMAL(19,4) NOT NULL,
  paid_on DATE NOT NULL, reference VARCHAR(80) NULL, note VARCHAR(250) NULL, created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_payout_owner (owner_id, period_to), FOREIGN KEY (owner_id) REFERENCES rental_owner(id)
);

CREATE TABLE rental_maintenance (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NULL, property_id BIGINT NOT NULL, unit_id BIGINT NULL,
  title VARCHAR(150) NOT NULL, description VARCHAR(1000) NULL, priority VARCHAR(8) NOT NULL DEFAULT 'NORMAL', status VARCHAR(12) NOT NULL DEFAULT 'OPEN',
  reported_by VARCHAR(150) NULL, reported_on DATE NOT NULL, assigned_to VARCHAR(150) NULL, scheduled_for DATE NULL, completed_on DATE NULL,
  cost DECIMAL(19,4) NOT NULL DEFAULT 0, currency_code CHAR(3) NOT NULL DEFAULT 'USD', charge_to VARCHAR(8) NOT NULL DEFAULT 'OWNER',
  resolution VARCHAR(1000) NULL, document_id BIGINT NULL, created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_maint_property (company_id, property_id, status), KEY ix_maint_status (company_id, status, priority),
  FOREIGN KEY (property_id) REFERENCES rental_property(id), FOREIGN KEY (unit_id) REFERENCES rental_unit(id)
);

-- a meter on a unit (water, electricity, gas), and each reading taken from it; billed to whoever holds the lease on the day
CREATE TABLE rental_meter (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, unit_id BIGINT NOT NULL, kind VARCHAR(12) NOT NULL, name VARCHAR(60) NOT NULL,
  measure VARCHAR(12) NOT NULL DEFAULT 'units', rate DECIMAL(14,4) NOT NULL, currency_code CHAR(3) NOT NULL, last_reading DECIMAL(14,3) NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE, created_at DATETIME(6) NOT NULL, UNIQUE KEY uq_meter (unit_id, name), FOREIGN KEY (unit_id) REFERENCES rental_unit(id)
);
CREATE TABLE rental_reading (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, meter_id BIGINT NOT NULL, lease_id BIGINT NULL, read_on DATE NOT NULL,
  previous DECIMAL(14,3) NOT NULL, reading DECIMAL(14,3) NOT NULL, quantity DECIMAL(14,3) NOT NULL, amount DECIMAL(19,4) NOT NULL, document_id BIGINT NULL,
  created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL, KEY ix_reading_meter (meter_id, read_on), KEY ix_reading_open (company_id, document_id),
  FOREIGN KEY (meter_id) REFERENCES rental_meter(id)
);
-- extra charges billed with every rent period of a lease
CREATE TABLE rental_lease_charge (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, lease_id BIGINT NOT NULL, description VARCHAR(120) NOT NULL,
  amount DECIMAL(19,4) NOT NULL, KEY ix_lease_charge (lease_id), FOREIGN KEY (lease_id) REFERENCES rental_lease(id)
);

-- utilities passed on to tenants are income of their own
INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('4891','Utilities recharged to tenants','INCOME','4000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '4900') x));
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t JOIN account s ON s.code = '4900' AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code = '4891' AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES ('RENT_UTILITIES','Utilities recharged to tenants','4891',28);


INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'REN.OWNER' code,'Owners' name,'/m/rental-owners' route,5 ord
      UNION ALL SELECT 'REN.STATEMENT','Owner Statements','/rentals/statements',6
      UNION ALL SELECT 'REN.MAINT','Maintenance','/m/rental-maintenance',7
      UNION ALL SELECT 'REN.METER','Meters','/m/rental-meters',8
      UNION ALL SELECT 'REN.READING','Meter Readings','/m/rental-readings',9
      UNION ALL SELECT 'REN.REPORT','Rental Reports','/rentals/reports',10) x ON m.code = 'REN';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('REN.OWNER','VIEW,CREATE,EDIT'),('REN.STATEMENT','VIEW,CREATE,PRINT'),('REN.MAINT','VIEW,CREATE,EDIT'),('REN.METER','VIEW,CREATE,EDIT'),
  ('REN.READING','VIEW,CREATE'),('REN.REPORT','VIEW,EXPORT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;

-- whoever works with rentals today gets the matching right on each new screen
CREATE TEMPORARY TABLE grant_map (src VARCHAR(60), dst VARCHAR(60));
INSERT INTO grant_map VALUES
 ('REN.PROPERTY.VIEW','REN.OWNER.VIEW'),('REN.PROPERTY.CREATE','REN.OWNER.CREATE'),('REN.PROPERTY.EDIT','REN.OWNER.EDIT'),
 ('REN.ROLL.VIEW','REN.STATEMENT.VIEW'),('REN.BILLING.CREATE','REN.STATEMENT.CREATE'),('REN.LEASE.PRINT','REN.STATEMENT.PRINT'),
 ('REN.LEASE.VIEW','REN.MAINT.VIEW'),('REN.LEASE.CREATE','REN.MAINT.CREATE'),('REN.LEASE.POST','REN.MAINT.EDIT'),
 ('REN.PROPERTY.VIEW','REN.METER.VIEW'),('REN.PROPERTY.CREATE','REN.METER.CREATE'),('REN.PROPERTY.EDIT','REN.METER.EDIT'),
 ('REN.BILLING.VIEW','REN.READING.VIEW'),('REN.BILLING.CREATE','REN.READING.CREATE'),
 ('REN.ROLL.EXPORT','REN.REPORT.EXPORT');
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id, o.name src FROM role_permission rp JOIN permission o ON o.id = rp.permission_id AND o.name LIKE 'REN.%' WHERE NOT rp.is_deleted) r
JOIN grant_map g ON g.src = r.src JOIN permission n ON n.name = g.dst;
-- the reports need only a look at the roll
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id AND o.name = 'REN.ROLL.VIEW' WHERE NOT rp.is_deleted) r
JOIN permission n ON n.name = 'REN.REPORT.VIEW';
DROP TEMPORARY TABLE grant_map;
