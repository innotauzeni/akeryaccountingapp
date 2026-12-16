-- The Books screens of Fleet and Logistics: what has not reached the accounts yet, and profit by vehicle from the ledger.
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'FLT' mc, 'FLT.BOOKS' code, 'Fleet and the Books' name, '/transport/books' route, 12 ord UNION ALL SELECT 'TRN','TRN.BOOKS','Logistics and the Books','/logistics/books',12) x ON x.mc = m.code;
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('FLT.BOOKS','VIEW,CREATE'),('TRN.BOOKS','VIEW,CREATE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
CREATE TEMPORARY TABLE grant_map (src VARCHAR(60), dst VARCHAR(60));
INSERT INTO grant_map VALUES ('FLT.OVERVIEW.VIEW','FLT.BOOKS.VIEW'),('FLT.VEHICLE.CREATE','FLT.BOOKS.CREATE'),('TRN.OVERVIEW.VIEW','TRN.BOOKS.VIEW'),('TRN.JOB.CREATE','TRN.BOOKS.CREATE');
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id, o.name src FROM role_permission rp JOIN permission o ON o.id = rp.permission_id AND o.name IN ('FLT.OVERVIEW.VIEW','FLT.VEHICLE.CREATE','TRN.OVERVIEW.VIEW','TRN.JOB.CREATE') WHERE NOT rp.is_deleted) r
JOIN grant_map g ON g.src = r.src JOIN permission n ON n.name = g.dst;
DROP TEMPORARY TABLE grant_map;
