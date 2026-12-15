-- taking back the latest meter reading has its own right
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, 'REN.READING.DELETE', CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM sub_module s JOIN system_action a ON a.code = 'DELETE' JOIN system_module m ON m.id = s.module_id WHERE s.code = 'REN.READING';
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id AND o.name = 'REN.READING.CREATE' WHERE NOT rp.is_deleted) r
JOIN permission n ON n.name = 'REN.READING.DELETE';
