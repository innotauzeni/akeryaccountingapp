-- Large reports prepared in the background and kept for a few days as downloads. The result is a compressed file stored in
-- pieces, so any size works and any server of a group can hand it out.
CREATE TABLE report_job (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NULL, user_id BIGINT NOT NULL,
  kind VARCHAR(30) NOT NULL, title VARCHAR(200) NOT NULL, params VARCHAR(1000) NOT NULL, status VARCHAR(10) NOT NULL,
  row_count BIGINT NOT NULL DEFAULT 0, bytes BIGINT NOT NULL DEFAULT 0, error VARCHAR(500),
  created_at DATETIME(6) NOT NULL, started_at DATETIME(6) NULL, finished_at DATETIME(6) NULL,
  KEY ix_report_job (tenant_id, user_id, created_at)
);
CREATE TABLE report_chunk (
  job_id BIGINT NOT NULL, seq INT NOT NULL, data MEDIUMBLOB NOT NULL, PRIMARY KEY (job_id, seq),
  FOREIGN KEY (job_id) REFERENCES report_job(id) ON DELETE CASCADE
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'RPT.EXPORTS', 'Report Downloads', '/reports/downloads', s.sort_order + 1, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'RPT.TRIAL';

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('RPT.EXPORTS','VIEW');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
