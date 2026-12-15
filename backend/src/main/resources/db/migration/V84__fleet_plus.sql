-- Fleet, deeper: planned maintenance that knows what is due and when, tyres, pre-trip inspections, how a vehicle is owned, and the labour and parts in a repair.
ALTER TABLE fleet_vehicle ADD COLUMN ownership VARCHAR(20) NOT NULL DEFAULT 'OWNED', ADD COLUMN colour VARCHAR(30) NULL, ADD COLUMN engine_number VARCHAR(40) NULL,
  ADD COLUMN gps_device VARCHAR(60) NULL, ADD COLUMN tyre_count INT NULL;
ALTER TABLE fleet_service ADD COLUMN labour_cost DECIMAL(16,2) NULL, ADD COLUMN parts_cost DECIMAL(16,2) NULL, ADD COLUMN work_order VARCHAR(40) NULL;

-- rentals: what kind of unit it is (flat, shop, office ...), from the company's own list
ALTER TABLE rental_unit ADD COLUMN unit_type VARCHAR(40) NULL;

-- what each vehicle must have done, and how often (every so many kilometres, every so many days, or both); the last time is kept up to date by the service records
CREATE TABLE fleet_schedule (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, vehicle_id BIGINT NOT NULL, kind VARCHAR(40) NOT NULL, description VARCHAR(150) NULL,
  every_km DECIMAL(10,1) NULL, every_days INT NULL, last_km DECIMAL(12,1) NULL, last_on DATE NULL, active BOOLEAN NOT NULL DEFAULT TRUE, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_schedule (vehicle_id, kind), KEY ix_schedule_company (company_id), FOREIGN KEY (vehicle_id) REFERENCES fleet_vehicle(id)
);

CREATE TABLE fleet_tyre (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, vehicle_id BIGINT NOT NULL, position VARCHAR(40) NULL, serial VARCHAR(60) NULL,
  brand VARCHAR(60) NULL, size VARCHAR(30) NULL, cost DECIMAL(14,2) NULL, currency_code CHAR(3) NULL, fitted_on DATE NOT NULL, fitted_km DECIMAL(12,1) NOT NULL,
  status VARCHAR(8) NOT NULL DEFAULT 'FITTED', removed_on DATE NULL, removed_km DECIMAL(12,1) NULL, removal_reason VARCHAR(120) NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_tyre_vehicle (vehicle_id, status), KEY ix_tyre_company (company_id), FOREIGN KEY (vehicle_id) REFERENCES fleet_vehicle(id)
);

CREATE TABLE fleet_inspection (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, vehicle_id BIGINT NOT NULL, driver_id BIGINT NULL, inspected_on DATE NOT NULL,
  odometer DECIMAL(12,1) NULL, result VARCHAR(4) NOT NULL, notes VARCHAR(500) NULL, created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_insp_vehicle (vehicle_id, inspected_on), KEY ix_insp_company (company_id, inspected_on), FOREIGN KEY (vehicle_id) REFERENCES fleet_vehicle(id)
);
CREATE TABLE fleet_inspection_item (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, inspection_id BIGINT NOT NULL, item_code VARCHAR(40) NOT NULL, item_name VARCHAR(100) NOT NULL, ok BOOLEAN NOT NULL, note VARCHAR(200) NULL,
  KEY ix_insp_item (inspection_id), FOREIGN KEY (inspection_id) REFERENCES fleet_inspection(id)
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'FLT.SCHEDULE' code,'Maintenance Plan' name,'/m/fleet-schedules' route,8 ord
      UNION ALL SELECT 'FLT.TYRE','Tyres','/m/fleet-tyres',9
      UNION ALL SELECT 'FLT.INSPECTION','Inspections','/fleet/inspections',10) x ON m.code = 'FLT';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('FLT.SCHEDULE','VIEW,CREATE,EDIT,DELETE'),('FLT.TYRE','VIEW,CREATE,EDIT'),('FLT.INSPECTION','VIEW,CREATE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
CREATE TEMPORARY TABLE grant_map (src VARCHAR(60), dst VARCHAR(60));
INSERT INTO grant_map VALUES
 ('FLT.VEHICLE.VIEW','FLT.SCHEDULE.VIEW'),('FLT.VEHICLE.CREATE','FLT.SCHEDULE.CREATE'),('FLT.VEHICLE.EDIT','FLT.SCHEDULE.EDIT'),('FLT.VEHICLE.EDIT','FLT.SCHEDULE.DELETE'),
 ('FLT.VEHICLE.VIEW','FLT.TYRE.VIEW'),('FLT.VEHICLE.CREATE','FLT.TYRE.CREATE'),('FLT.VEHICLE.EDIT','FLT.TYRE.EDIT'),
 ('FLT.VEHICLE.VIEW','FLT.INSPECTION.VIEW'),('FLT.VEHICLE.CREATE','FLT.INSPECTION.CREATE');
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id, o.name src FROM role_permission rp JOIN permission o ON o.id = rp.permission_id AND o.name LIKE 'FLT.VEHICLE.%' WHERE NOT rp.is_deleted) r
JOIN grant_map g ON g.src = r.src JOIN permission n ON n.name = g.dst;
DROP TEMPORARY TABLE grant_map;
