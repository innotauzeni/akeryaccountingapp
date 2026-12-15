-- Fleet: vehicles and drivers, fuel, services and repairs, insurance and licence papers, incidents. Each vehicle has its own cost centre,
-- so what it earns and costs can be read from the ledger like a project.
CREATE TABLE fleet_driver (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(150) NOT NULL, phone VARCHAR(40) NULL,
  licence_number VARCHAR(60) NULL, licence_class VARCHAR(30) NULL, licence_expiry DATE NULL, notes VARCHAR(500) NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE, created_at DATETIME(6) NOT NULL,
  KEY ix_driver_company (company_id, tenant_id)
);
CREATE TABLE fleet_vehicle (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NULL,
  code VARCHAR(20) NOT NULL, reg_number VARCHAR(30) NOT NULL, make VARCHAR(60) NULL, model VARCHAR(60) NULL, year_made INT NULL, vin VARCHAR(40) NULL,
  vehicle_type VARCHAR(12) NOT NULL DEFAULT 'TRUCK', fuel_type VARCHAR(10) NOT NULL DEFAULT 'DIESEL', tank_litres DECIMAL(8,1) NULL, capacity_kg DECIMAL(12,1) NULL,
  odometer DECIMAL(12,1) NOT NULL DEFAULT 0, status VARCHAR(14) NOT NULL DEFAULT 'ACTIVE', driver_id BIGINT NULL, cost_centre_id BIGINT NOT NULL,
  purchase_date DATE NULL, purchase_cost DECIMAL(16,2) NULL, notes VARCHAR(500) NULL, active BOOLEAN NOT NULL DEFAULT TRUE, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_vehicle_code (company_id, code), UNIQUE KEY uq_vehicle_reg (company_id, reg_number),
  FOREIGN KEY (driver_id) REFERENCES fleet_driver(id), FOREIGN KEY (cost_centre_id) REFERENCES cost_centre(id)
);
CREATE TABLE fleet_fuel (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, vehicle_id BIGINT NOT NULL, driver_id BIGINT NULL,
  fill_date DATE NOT NULL, litres DECIMAL(10,2) NOT NULL, price DECIMAL(14,4) NOT NULL, amount DECIMAL(16,2) NOT NULL, currency_code CHAR(3) NOT NULL,
  odometer DECIMAL(12,1) NOT NULL, full_tank BOOLEAN NOT NULL DEFAULT TRUE, station VARCHAR(100) NULL, reference VARCHAR(60) NULL, journal_id BIGINT NULL,
  created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_fuel_vehicle (vehicle_id, fill_date), KEY ix_fuel_company (company_id, fill_date), FOREIGN KEY (vehicle_id) REFERENCES fleet_vehicle(id)
);
CREATE TABLE fleet_service (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, vehicle_id BIGINT NOT NULL,
  service_date DATE NOT NULL, kind VARCHAR(12) NOT NULL DEFAULT 'SERVICE', description VARCHAR(250) NOT NULL, supplier VARCHAR(120) NULL,
  cost DECIMAL(16,2) NOT NULL DEFAULT 0, currency_code CHAR(3) NOT NULL, odometer DECIMAL(12,1) NOT NULL, next_due_km DECIMAL(12,1) NULL, next_due_date DATE NULL,
  journal_id BIGINT NULL, created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_service_vehicle (vehicle_id, service_date), KEY ix_service_company (company_id, service_date), FOREIGN KEY (vehicle_id) REFERENCES fleet_vehicle(id)
);
CREATE TABLE fleet_document (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, vehicle_id BIGINT NOT NULL,
  kind VARCHAR(14) NOT NULL, reference VARCHAR(80) NULL, issued_on DATE NULL, expires_on DATE NOT NULL, cost DECIMAL(16,2) NULL, notes VARCHAR(300) NULL,
  created_at DATETIME(6) NOT NULL, KEY ix_fdoc_company (company_id, expires_on), FOREIGN KEY (vehicle_id) REFERENCES fleet_vehicle(id)
);
CREATE TABLE fleet_incident (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, vehicle_id BIGINT NOT NULL, driver_id BIGINT NULL,
  incident_date DATE NOT NULL, kind VARCHAR(12) NOT NULL DEFAULT 'ACCIDENT', description VARCHAR(500) NOT NULL, cost DECIMAL(16,2) NULL, currency_code CHAR(3) NULL,
  status VARCHAR(8) NOT NULL DEFAULT 'OPEN', resolution VARCHAR(500) NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_incident_company (company_id, incident_date), FOREIGN KEY (vehicle_id) REFERENCES fleet_vehicle(id)
);

-- accounts for fuel and for repairs
INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('6410','Fuel','EXPENSE','6400',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '6400') x)),
('6420','Vehicle repairs and servicing','EXPENSE','6500',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '6500') x));
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t JOIN account s ON s.code = CASE t.code WHEN '6410' THEN '6400' ELSE '6500' END AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code IN ('6410','6420') AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES ('FLEET_FUEL','Vehicle fuel','6410',45),('FLEET_REPAIRS','Vehicle repairs and servicing','6420',46);

-- menu
INSERT INTO system_module (section_id, code, name, icon, sort_order, uuid, created_at)
SELECT id, 'FLT', 'Fleet', 'truck', 9, UUID(), NOW(6) FROM section_module WHERE code = 'FINANCE';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'FLT.OVERVIEW' code,'Fleet Overview' name,'/fleet' route,1 ord
      UNION ALL SELECT 'FLT.VEHICLE','Vehicles','/m/fleet-vehicles',2
      UNION ALL SELECT 'FLT.DRIVER','Drivers','/m/fleet-drivers',3
      UNION ALL SELECT 'FLT.FUEL','Fuel','/m/fleet-fuel',4
      UNION ALL SELECT 'FLT.SERVICE','Services & Repairs','/m/fleet-service',5
      UNION ALL SELECT 'FLT.DOCUMENT','Insurance & Licences','/m/fleet-documents',6
      UNION ALL SELECT 'FLT.INCIDENT','Incidents','/m/fleet-incidents',7) x ON m.code = 'FLT';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('FLT.OVERVIEW','VIEW'),('FLT.VEHICLE','VIEW,CREATE,EDIT'),('FLT.DRIVER','VIEW,CREATE,EDIT'),('FLT.FUEL','VIEW,CREATE,DELETE'),
  ('FLT.SERVICE','VIEW,CREATE,DELETE'),('FLT.DOCUMENT','VIEW,CREATE,EDIT,DELETE'),('FLT.INCIDENT','VIEW,CREATE,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- people who run projects today get the fleet screens, with the same kind of right
CREATE TEMPORARY TABLE grant_map (src VARCHAR(60), dst VARCHAR(60));
INSERT INTO grant_map VALUES
 ('PRJ.PROJECT.VIEW','FLT.OVERVIEW.VIEW'),('PRJ.PROJECT.VIEW','FLT.VEHICLE.VIEW'),('PRJ.PROJECT.CREATE','FLT.VEHICLE.CREATE'),('PRJ.PROJECT.EDIT','FLT.VEHICLE.EDIT'),
 ('PRJ.PROJECT.VIEW','FLT.DRIVER.VIEW'),('PRJ.PROJECT.CREATE','FLT.DRIVER.CREATE'),('PRJ.PROJECT.EDIT','FLT.DRIVER.EDIT'),
 ('PRJ.PROJECT.VIEW','FLT.FUEL.VIEW'),('PRJ.PROJECT.CREATE','FLT.FUEL.CREATE'),('PRJ.PROJECT.EDIT','FLT.FUEL.DELETE'),
 ('PRJ.PROJECT.VIEW','FLT.SERVICE.VIEW'),('PRJ.PROJECT.CREATE','FLT.SERVICE.CREATE'),('PRJ.PROJECT.EDIT','FLT.SERVICE.DELETE'),
 ('PRJ.PROJECT.VIEW','FLT.DOCUMENT.VIEW'),('PRJ.PROJECT.CREATE','FLT.DOCUMENT.CREATE'),('PRJ.PROJECT.EDIT','FLT.DOCUMENT.EDIT'),('PRJ.PROJECT.EDIT','FLT.DOCUMENT.DELETE'),
 ('PRJ.PROJECT.VIEW','FLT.INCIDENT.VIEW'),('PRJ.PROJECT.CREATE','FLT.INCIDENT.CREATE'),('PRJ.PROJECT.EDIT','FLT.INCIDENT.EDIT');
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id, o.name src FROM role_permission rp JOIN permission o ON o.id = rp.permission_id AND o.name LIKE 'PRJ.PROJECT.%' WHERE NOT rp.is_deleted) r
JOIN grant_map g ON g.src = r.src JOIN permission n ON n.name = g.dst;
DROP TEMPORARY TABLE grant_map;
