-- Database backups taken from inside the system (system owner only), and clearing of the system error list.
CREATE TABLE db_backup (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, file_name VARCHAR(120) NOT NULL, size_bytes BIGINT NOT NULL DEFAULT 0,
  kind VARCHAR(10) NOT NULL, status VARCHAR(10) NOT NULL, message VARCHAR(500), seconds INT NOT NULL DEFAULT 0,
  created_by VARCHAR(190) NOT NULL, created_at DATETIME(6) NOT NULL, KEY ix_backup (created_at)
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,group_name,uuid,created_at)
SELECT s.module_id, 'LOG.BACKUP', 'Database Backups', '/m/backups', s.sort_order, s.group_name, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'LOG.ERROR';

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('LOG.BACKUP','VIEW,CREATE,DELETE,EXPORT'), ('LOG.ERROR','DELETE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
