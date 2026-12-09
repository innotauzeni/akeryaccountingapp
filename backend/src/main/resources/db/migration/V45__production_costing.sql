-- Production: labour and overhead cost per hour of a work centre, waste allowance on materials, and the quantity really made.
ALTER TABLE mfg_work_centre ADD COLUMN cost_per_hour DECIMAL(19,4) NOT NULL DEFAULT 0;
ALTER TABLE mfg_bom_line ADD COLUMN scrap_percent DECIMAL(7,2) NOT NULL DEFAULT 0;
ALTER TABLE mfg_order ADD COLUMN quantity_made DECIMAL(19,4) NULL, ADD COLUMN conversion_cost DECIMAL(19,4) NOT NULL DEFAULT 0;

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'MFG.REPORT', 'Production Report', '/manufacturing/report', s.sort_order + 1, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'MFG.SCHEDULE';

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('MFG.REPORT','VIEW,EXPORT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
