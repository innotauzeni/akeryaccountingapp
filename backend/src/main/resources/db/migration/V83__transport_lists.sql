-- Choices for the drop-down boxes of Fleet, Logistics and Rentals (vehicle types, kinds of service, cargo types, border posts ...) are kept here, for each company,
-- so they can be added to and renamed on screen instead of being fixed in the program. The first time a company uses a list, the usual choices are put in it.
CREATE TABLE transport_list (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  group_code VARCHAR(10) NOT NULL, list_key VARCHAR(30) NOT NULL, code VARCHAR(40) NOT NULL, name VARCHAR(100) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0, active BOOLEAN NOT NULL DEFAULT TRUE, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_tlist (company_id, list_key, code), KEY ix_tlist (company_id, list_key, active)
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'FLT' mc,'FLT.LIST' code,'Fleet Lists' name,'/m/fleet-lists' route,20 ord
      UNION ALL SELECT 'TRN','TRN.LIST','Logistics Lists','/m/logistics-lists',20
      UNION ALL SELECT 'REN','REN.LIST','Rental Lists','/m/rental-lists',20) x ON x.mc = m.code;
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('FLT.LIST','VIEW,CREATE,EDIT'),('TRN.LIST','VIEW,CREATE,EDIT'),('REN.LIST','VIEW,CREATE,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- people who may add vehicles, jobs and properties may keep the lists next to them
CREATE TEMPORARY TABLE grant_map (src VARCHAR(60), dst VARCHAR(60));
INSERT INTO grant_map VALUES
 ('FLT.VEHICLE.VIEW','FLT.LIST.VIEW'),('FLT.VEHICLE.CREATE','FLT.LIST.CREATE'),('FLT.VEHICLE.EDIT','FLT.LIST.EDIT'),
 ('TRN.JOB.VIEW','TRN.LIST.VIEW'),('TRN.JOB.CREATE','TRN.LIST.CREATE'),('TRN.JOB.EDIT','TRN.LIST.EDIT'),
 ('REN.PROPERTY.VIEW','REN.LIST.VIEW'),('REN.PROPERTY.CREATE','REN.LIST.CREATE'),('REN.PROPERTY.EDIT','REN.LIST.EDIT');
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id, o.name src FROM role_permission rp JOIN permission o ON o.id = rp.permission_id
      WHERE (o.name LIKE 'FLT.VEHICLE.%' OR o.name LIKE 'TRN.JOB.%' OR o.name LIKE 'REN.PROPERTY.%') AND NOT rp.is_deleted) r
JOIN grant_map g ON g.src = r.src JOIN permission n ON n.name = g.dst;
DROP TEMPORARY TABLE grant_map;
