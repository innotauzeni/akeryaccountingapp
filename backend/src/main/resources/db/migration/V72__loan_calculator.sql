-- A loan calculator for loan officers: any loan worked out under flat and reducing balance, with every formula shown.
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, 'LON.CALC', 'Loan Calculator', '/lending/calculator', 1, UUID(), NOW(6) FROM system_module m WHERE m.code = 'LON';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('LON.CALC','VIEW');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- whoever may see loan applications may use the calculator
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT DISTINCT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'LON.APPLICATION.VIEW' JOIN permission n ON n.name = 'LON.CALC.VIEW' WHERE NOT rp.is_deleted;
