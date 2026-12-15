-- Logistics: transport jobs from booking to proof of delivery, with a timeline, a link customers can use to follow their goods, and an invoice for the freight.
CREATE TABLE logistics_job (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  number VARCHAR(40) NOT NULL, tracking_token CHAR(14) NOT NULL, party_id BIGINT NULL, customer_reference VARCHAR(80) NULL,
  origin VARCHAR(200) NOT NULL, destination VARCHAR(200) NOT NULL, cargo VARCHAR(250) NOT NULL, weight_kg DECIMAL(12,1) NULL, packages INT NULL,
  pickup_date DATE NULL, delivery_due DATE NULL, vehicle_id BIGINT NULL, driver_id BIGINT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'BOOKED', price DECIMAL(16,2) NULL, currency_code CHAR(3) NOT NULL, distance_km DECIMAL(10,1) NULL,
  dispatched_at DATETIME(6) NULL, delivered_at DATETIME(6) NULL, received_by VARCHAR(120) NULL, delivery_note VARCHAR(500) NULL, document_id BIGINT NULL,
  notes VARCHAR(500) NULL, created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_job_number (company_id, number), UNIQUE KEY uq_job_token (tracking_token),
  KEY ix_job_status (company_id, status, delivery_due), KEY ix_job_vehicle (vehicle_id, status),
  FOREIGN KEY (vehicle_id) REFERENCES fleet_vehicle(id), FOREIGN KEY (driver_id) REFERENCES fleet_driver(id)
);
CREATE TABLE logistics_event (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, job_id BIGINT NOT NULL, event_at DATETIME(6) NOT NULL, status VARCHAR(12) NOT NULL, location VARCHAR(150) NULL, note VARCHAR(300) NULL,
  public_note BOOLEAN NOT NULL DEFAULT TRUE, created_by VARCHAR(190) NULL, KEY ix_event_job (job_id, event_at), FOREIGN KEY (job_id) REFERENCES logistics_job(id)
);

INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES ('SHIPMENT','Transport job','JOB/{BRANCH}/{YYYY}/{SEQ:5}','YEAR',NULL,NULL);

-- freight income
INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('4120','Freight and transport income','INCOME','4000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '4100') x));
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t JOIN account s ON s.code = '4100' AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code = '4120' AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES ('FREIGHT_INCOME','Freight and transport income','4120',47);

-- menu
INSERT INTO system_module (section_id, code, name, icon, sort_order, uuid, created_at)
SELECT id, 'TRN', 'Logistics', 'truck', 9, UUID(), NOW(6) FROM section_module WHERE code = 'FINANCE';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'TRN.OVERVIEW' code,'Logistics Overview' name,'/logistics' route,1 ord
      UNION ALL SELECT 'TRN.JOB','Transport Jobs','/logistics/jobs',2) x ON m.code = 'TRN';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('TRN.OVERVIEW','VIEW'),('TRN.JOB','VIEW,CREATE,EDIT,PRINT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- people who raise invoices today may work with jobs
CREATE TEMPORARY TABLE grant_map (src VARCHAR(60), dst VARCHAR(60));
INSERT INTO grant_map VALUES
 ('AR.INVOICE.VIEW','TRN.OVERVIEW.VIEW'),('AR.INVOICE.VIEW','TRN.JOB.VIEW'),('AR.INVOICE.CREATE','TRN.JOB.CREATE'),('AR.INVOICE.CREATE','TRN.JOB.EDIT'),('AR.INVOICE.VIEW','TRN.JOB.PRINT');
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id, o.name src FROM role_permission rp JOIN permission o ON o.id = rp.permission_id AND o.name LIKE 'AR.INVOICE.%' WHERE NOT rp.is_deleted) r
JOIN grant_map g ON g.src = r.src JOIN permission n ON n.name = g.dst;
DROP TEMPORARY TABLE grant_map;
