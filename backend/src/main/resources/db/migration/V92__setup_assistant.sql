-- The setup assistant (business description, then the accounts, year and tax to create) and the accounts each module posts to.

-- A Gemini key for the assistant, kept encrypted beside the Claude one. Either can be left empty.
ALTER TABLE ai_config ADD COLUMN gemini_key_cipher VARCHAR(600) NULL, ADD COLUMN gemini_model VARCHAR(60) NULL;

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'FIN.SETUP', 'Setup Assistant', '/setup', 0, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'FIN.ACCOUNT';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'FIN.MODACC', 'Module Accounts', '/module-accounts', 1, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'FIN.ACCOUNT';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('FIN.SETUP','VIEW'),('FIN.MODACC','VIEW,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
CREATE TEMPORARY TABLE grant_map (src VARCHAR(60), dst VARCHAR(60));
INSERT INTO grant_map VALUES ('FIN.ACCOUNT.CREATE','FIN.SETUP.VIEW'),('FIN.ACCOUNT.VIEW','FIN.MODACC.VIEW'),('FIN.ACCOUNT.CREATE','FIN.MODACC.EDIT');
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id, o.name src FROM role_permission rp JOIN permission o ON o.id = rp.permission_id AND o.name IN ('FIN.ACCOUNT.CREATE','FIN.ACCOUNT.VIEW') WHERE NOT rp.is_deleted) r
JOIN grant_map g ON g.src = r.src JOIN permission n ON n.name = g.dst;
DROP TEMPORARY TABLE grant_map;
