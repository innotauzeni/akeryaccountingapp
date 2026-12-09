-- User acceptance testing: a session per client or release, with its test cases and results.
CREATE TABLE uat_session (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(120) NOT NULL,
  version VARCHAR(30), prepared_by VARCHAR(150), status VARCHAR(8) NOT NULL DEFAULT 'OPEN',
  client_signatory VARCHAR(150), supplier_signatory VARCHAR(150), signed_at DATETIME(6), remarks VARCHAR(1000),
  created_at DATETIME(6) NOT NULL, KEY ix_uat (company_id, tenant_id)
);
CREATE TABLE uat_case (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, session_id BIGINT NOT NULL, code VARCHAR(20) NOT NULL, module VARCHAR(60) NOT NULL,
  title VARCHAR(200) NOT NULL, steps VARCHAR(1000), expected VARCHAR(500) NOT NULL, result VARCHAR(10) NOT NULL DEFAULT 'UNTESTED',
  comment VARCHAR(1000), tester VARCHAR(190), tested_at DATETIME(6),
  FOREIGN KEY (session_id) REFERENCES uat_session(id) ON DELETE CASCADE
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'SET.UAT', 'User Acceptance Testing', '/settings/uat', s.sort_order, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'SET.GENERAL';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'RPT.YEARS', 'Profit by Year', '/reports/years', s.sort_order + 1, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'RPT.TRIAL';

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('SET.UAT','VIEW,CREATE,EDIT'), ('RPT.YEARS','VIEW,EXPORT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
