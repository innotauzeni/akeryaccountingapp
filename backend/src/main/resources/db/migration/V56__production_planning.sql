-- Standard cost per unit on a recipe, and a planning screen that says what to buy.
ALTER TABLE mfg_bom ADD COLUMN standard_cost DECIMAL(19,4) NULL;

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'MFG.PLAN', 'Material Planning', '/manufacturing/planning', s.sort_order + 1, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'MFG.REPORT';

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('MFG.PLAN','VIEW,EXPORT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
