CREATE TABLE cost_centre (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  code VARCHAR(20) NOT NULL, name VARCHAR(100) NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uk_cost_centre (company_id, code)
);
ALTER TABLE journal_line ADD cost_centre_id BIGINT NULL, ADD FOREIGN KEY (cost_centre_id) REFERENCES cost_centre(id);
ALTER TABLE trade_line ADD cost_centre_id BIGINT NULL, ADD FOREIGN KEY (cost_centre_id) REFERENCES cost_centre(id);

INSERT INTO sub_module (module_id,code,name,route,sort_order,group_name,uuid,created_at)
SELECT m.id, 'FIN.COSTCENTRE', 'Cost Centres', '/m/cost-centres', 7, 'Ledger Setup', UUID(), NOW(6) FROM system_module m WHERE m.code = 'FIN';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, 'RPT.COSTCENTRE', 'Cost Centre Report', '/reports/cost-centres', 6, UUID(), NOW(6) FROM system_module m WHERE m.code = 'RPT';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('FIN.COSTCENTRE','VIEW,CREATE,EDIT'),('RPT.COSTCENTRE','VIEW,EXPORT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
