-- Logistics, deeper: what is carried and how (cargo, service level, packages, cross-border papers), rate cards and quotes, extra charges on a job, jobs with several stops,
-- trips that carry several jobs on one vehicle with a driver's advance and expenses, hired-in carriers, and claims for damaged or lost goods.
ALTER TABLE logistics_job
  ADD COLUMN cargo_type VARCHAR(40) NULL, ADD COLUMN service_level VARCHAR(40) NULL, ADD COLUMN package_type VARCHAR(40) NULL, ADD COLUMN volume_m3 DECIMAL(10,2) NULL,
  ADD COLUMN declared_value DECIMAL(16,2) NULL, ADD COLUMN consignee_name VARCHAR(120) NULL, ADD COLUMN consignee_phone VARCHAR(40) NULL, ADD COLUMN receiver_id_number VARCHAR(40) NULL,
  ADD COLUMN cross_border BOOLEAN NOT NULL DEFAULT FALSE, ADD COLUMN border_post VARCHAR(40) NULL, ADD COLUMN customs_reference VARCHAR(80) NULL,
  ADD COLUMN rate_id BIGINT NULL, ADD COLUMN trip_id BIGINT NULL, ADD COLUMN failure_reason VARCHAR(40) NULL,
  ADD COLUMN carrier_party_id BIGINT NULL, ADD COLUMN carrier_vehicle VARCHAR(40) NULL, ADD COLUMN carrier_driver VARCHAR(100) NULL, ADD COLUMN carrier_cost DECIMAL(16,2) NULL;

CREATE TABLE logistics_rate (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(120) NOT NULL, origin VARCHAR(200) NULL, destination VARCHAR(200) NULL,
  cargo_type VARCHAR(40) NULL, basis VARCHAR(8) NOT NULL DEFAULT 'TRIP', rate DECIMAL(16,4) NOT NULL, min_charge DECIMAL(16,2) NULL, currency_code CHAR(3) NOT NULL,
  distance_km DECIMAL(10,1) NULL, notes VARCHAR(300) NULL, active BOOLEAN NOT NULL DEFAULT TRUE, created_at DATETIME(6) NOT NULL, KEY ix_rate_company (company_id, active)
);

CREATE TABLE logistics_charge (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, job_id BIGINT NOT NULL, charge_type VARCHAR(40) NOT NULL, description VARCHAR(200) NULL, amount DECIMAL(16,2) NOT NULL,
  created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL, KEY ix_charge_job (job_id), FOREIGN KEY (job_id) REFERENCES logistics_job(id)
);

CREATE TABLE logistics_stop (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, job_id BIGINT NOT NULL, seq INT NOT NULL, kind VARCHAR(10) NOT NULL, place VARCHAR(200) NOT NULL, contact VARCHAR(120) NULL, phone VARCHAR(40) NULL,
  planned_on DATE NULL, status VARCHAR(8) NOT NULL DEFAULT 'PENDING', done_at DATETIME(6) NULL, received_by VARCHAR(120) NULL, note VARCHAR(300) NULL,
  KEY ix_stop_job (job_id, seq), FOREIGN KEY (job_id) REFERENCES logistics_job(id)
);

CREATE TABLE logistics_trip (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL, number VARCHAR(40) NOT NULL, vehicle_id BIGINT NOT NULL, driver_id BIGINT NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'PLANNED', planned_start DATE NULL, started_at DATETIME(6) NULL, ended_at DATETIME(6) NULL, start_odometer DECIMAL(12,1) NULL, end_odometer DECIMAL(12,1) NULL,
  advance_amount DECIMAL(16,2) NULL, advance_currency CHAR(3) NULL, notes VARCHAR(300) NULL, created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_trip_number (company_id, number), KEY ix_trip_status (company_id, status), FOREIGN KEY (vehicle_id) REFERENCES fleet_vehicle(id), FOREIGN KEY (driver_id) REFERENCES fleet_driver(id)
);
ALTER TABLE logistics_job ADD KEY ix_job_trip (trip_id), ADD FOREIGN KEY (trip_id) REFERENCES logistics_trip(id), ADD FOREIGN KEY (rate_id) REFERENCES logistics_rate(id);

CREATE TABLE logistics_expense (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, trip_id BIGINT NULL, job_id BIGINT NULL, vehicle_id BIGINT NULL, expense_type VARCHAR(40) NOT NULL,
  amount DECIMAL(16,2) NOT NULL, currency_code CHAR(3) NOT NULL, spent_on DATE NOT NULL, note VARCHAR(250) NULL, journal_id BIGINT NULL, created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_expense_trip (trip_id), KEY ix_expense_company (company_id, spent_on)
);

CREATE TABLE logistics_claim (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, job_id BIGINT NOT NULL, claim_kind VARCHAR(40) NOT NULL, amount DECIMAL(16,2) NULL, currency_code CHAR(3) NULL,
  status VARCHAR(8) NOT NULL DEFAULT 'OPEN', note VARCHAR(500) NULL, resolution VARCHAR(500) NULL, claimed_on DATE NOT NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_claim_company (company_id, status), FOREIGN KEY (job_id) REFERENCES logistics_job(id)
);

INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES ('TRIP','Transport trip','TRP/{BRANCH}/{YYYY}/{SEQ:5}','YEAR',NULL,NULL);

-- trip costs (tolls, border fees, allowances) are an expense of their own
INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('6430','Trip costs (tolls, border fees, allowances)','EXPENSE','6400',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '6400') x));
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t JOIN account s ON s.code = '6400' AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code = '6430' AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES ('LOGISTICS_COSTS','Trip costs (tolls, border fees, allowances)','6430',48);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'TRN.TRIP' code,'Trips' name,'/logistics/trips' route,3 ord
      UNION ALL SELECT 'TRN.RATE','Rate Cards','/m/logistics-rates',4
      UNION ALL SELECT 'TRN.EXPENSE','Trip Expenses','/m/logistics-expenses',5
      UNION ALL SELECT 'TRN.CLAIM','Claims','/m/logistics-claims',6) x ON m.code = 'TRN';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('TRN.TRIP','VIEW,CREATE,EDIT'),('TRN.RATE','VIEW,CREATE,EDIT'),('TRN.EXPENSE','VIEW,CREATE,DELETE'),('TRN.CLAIM','VIEW,CREATE,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
CREATE TEMPORARY TABLE grant_map (src VARCHAR(60), dst VARCHAR(60));
INSERT INTO grant_map VALUES
 ('TRN.JOB.VIEW','TRN.TRIP.VIEW'),('TRN.JOB.CREATE','TRN.TRIP.CREATE'),('TRN.JOB.EDIT','TRN.TRIP.EDIT'),
 ('TRN.JOB.VIEW','TRN.RATE.VIEW'),('TRN.JOB.CREATE','TRN.RATE.CREATE'),('TRN.JOB.EDIT','TRN.RATE.EDIT'),
 ('TRN.JOB.VIEW','TRN.EXPENSE.VIEW'),('TRN.JOB.CREATE','TRN.EXPENSE.CREATE'),('TRN.JOB.EDIT','TRN.EXPENSE.DELETE'),
 ('TRN.JOB.VIEW','TRN.CLAIM.VIEW'),('TRN.JOB.CREATE','TRN.CLAIM.CREATE'),('TRN.JOB.EDIT','TRN.CLAIM.EDIT');
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id, o.name src FROM role_permission rp JOIN permission o ON o.id = rp.permission_id AND o.name LIKE 'TRN.JOB.%' WHERE NOT rp.is_deleted) r
JOIN grant_map g ON g.src = r.src JOIN permission n ON n.name = g.dst;
DROP TEMPORARY TABLE grant_map;
