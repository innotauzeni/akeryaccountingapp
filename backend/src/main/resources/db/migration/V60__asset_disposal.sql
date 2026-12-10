-- Disposing of a fixed asset: sold, scrapped or written off.
ALTER TABLE fixed_asset ADD COLUMN disposed_on DATE NULL, ADD COLUMN disposal_proceeds DECIMAL(19,4) NULL, ADD COLUMN disposal_journal_id BIGINT NULL;
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'FAS.DISPOSE', 'Asset Disposal', '/assets/disposal', s.sort_order + 1, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'FAS.DEPRECIATION';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('FAS.DISPOSE','VIEW,POST');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'FAS.DEPRECIATION.CREATE'
JOIN permission n ON n.name IN ('FAS.DISPOSE.VIEW','FAS.DISPOSE.POST') WHERE NOT rp.is_deleted;
