-- Fuller backups, car rental and insurance brokerage.

CREATE TABLE backup_setting (id TINYINT PRIMARY KEY, copy_dir VARCHAR(300) NULL, include_files BOOLEAN NOT NULL DEFAULT TRUE);
INSERT INTO backup_setting (id, copy_dir, include_files) VALUES (1, NULL, TRUE);
ALTER TABLE db_backup ADD COLUMN files_name VARCHAR(120) NULL;

-- Car rental: the cars are Fleet vehicles; what they cost to hire and each hiring live here.
CREATE TABLE car_rate (
    vehicle_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, category VARCHAR(40) NULL,
    daily DECIMAL(19,4) NOT NULL, weekly DECIMAL(19,4) NULL, free_km INT NOT NULL DEFAULT 0, extra_km DECIMAL(19,4) NOT NULL DEFAULT 0,
    fuel_eighth DECIMAL(19,4) NOT NULL DEFAULT 0, deposit DECIMAL(19,4) NOT NULL DEFAULT 0, for_hire BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE car_booking (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL, number VARCHAR(20) NOT NULL,
    vehicle_id BIGINT NOT NULL, customer_id BIGINT NOT NULL, driver_name VARCHAR(150) NOT NULL, licence_no VARCHAR(40) NOT NULL, licence_expiry DATE NOT NULL,
    pickup_on DATETIME NOT NULL, return_due DATETIME NOT NULL, returned_on DATETIME NULL, status VARCHAR(10) NOT NULL,
    daily DECIMAL(19,4) NOT NULL, weekly DECIMAL(19,4) NULL, free_km INT NOT NULL, extra_km DECIMAL(19,4) NOT NULL, fuel_eighth DECIMAL(19,4) NOT NULL,
    deposit_due DECIMAL(19,4) NOT NULL, deposit_held DECIMAL(19,4) NOT NULL DEFAULT 0,
    odo_out INT NULL, fuel_out INT NULL, odo_in INT NULL, fuel_in INT NULL, notes VARCHAR(500) NULL, damage_notes VARCHAR(500) NULL, invoice_id BIGINT NULL,
    created_by VARCHAR(190) NOT NULL, created_at DATETIME(6) NOT NULL,
    UNIQUE KEY uq_car_booking (company_id, number), KEY ix_car_booking_vehicle (vehicle_id, pickup_on)
);
CREATE TABLE car_booking_extra (booking_id BIGINT NOT NULL, code VARCHAR(40) NOT NULL, name VARCHAR(100) NOT NULL, amount DECIMAL(19,4) NOT NULL, per_day BOOLEAN NOT NULL, KEY ix_car_extra (booking_id));

-- Insurance brokerage: insurers' policies sold to clients; the premium is owed to the insurer, the commission is earned.
CREATE TABLE ins_insurer (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(150) NOT NULL,
    commission_pct DECIMAL(9,4) NOT NULL DEFAULT 0, contact VARCHAR(200) NULL, active BOOLEAN NOT NULL DEFAULT TRUE, UNIQUE KEY uq_ins_insurer (company_id, name)
);
CREATE TABLE ins_policy (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, number VARCHAR(20) NOT NULL, client_id BIGINT NOT NULL,
    insurer_id BIGINT NOT NULL, class_code VARCHAR(40) NOT NULL, insured VARCHAR(300) NOT NULL, insurer_ref VARCHAR(60) NULL,
    sum_insured DECIMAL(19,4) NULL, premium DECIMAL(19,4) NOT NULL, frequency VARCHAR(10) NOT NULL, commission_pct DECIMAL(9,4) NOT NULL,
    start_on DATE NOT NULL, end_on DATE NOT NULL, next_premium_on DATE NULL, status VARCHAR(10) NOT NULL DEFAULT 'ACTIVE', created_at DATETIME(6) NOT NULL,
    UNIQUE KEY uq_ins_policy (company_id, number), KEY ix_ins_due (company_id, next_premium_on)
);
CREATE TABLE ins_remittance (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, insurer_id BIGINT NOT NULL, paid_on DATE NOT NULL,
    amount DECIMAL(19,4) NOT NULL, account_id BIGINT NOT NULL, reference VARCHAR(60) NULL, journal_id BIGINT NOT NULL
);
CREATE TABLE ins_premium (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, policy_id BIGINT NOT NULL, period_from DATE NOT NULL, premium DECIMAL(19,4) NOT NULL, commission DECIMAL(19,4) NOT NULL,
    invoice_id BIGINT NOT NULL, remittance_id BIGINT NULL, UNIQUE KEY uq_ins_premium (policy_id, period_from)
);
CREATE TABLE ins_claim (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, number VARCHAR(20) NOT NULL, policy_id BIGINT NOT NULL,
    incident_on DATE NOT NULL, reported_on DATE NOT NULL, description VARCHAR(500) NOT NULL, claimed DECIMAL(19,4) NULL, paid DECIMAL(19,4) NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'OPEN', notes VARCHAR(500) NULL, updated_at DATETIME(6) NOT NULL, UNIQUE KEY uq_ins_claim (company_id, number)
);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('2285','Car rental deposits held','LIABILITY','2000',1,NULL), ('2286','Insurance premiums owed to insurers','LIABILITY','2000',1,NULL),
('4140','Car rental income','INCOME','4000',1,NULL), ('4150','Insurance commission','INCOME','4000',1,NULL);
INSERT INTO posting_key (code, name, default_account_code, sort_order) VALUES
('CAR_HIRE_INCOME','Car rental income','4140',57), ('CAR_DEPOSITS','Car rental deposits held','2285',58),
('INS_PREMIUMS_OWED','Premiums owed to insurers','2286',59), ('INS_COMMISSION','Insurance commission','4150',60);

INSERT INTO system_module (section_id, code, name, icon, sort_order, uuid, created_at)
SELECT s.id, x.code, x.name, x.icon, 9, UUID(), NOW(6) FROM section_module s
JOIN (SELECT 'CAR' code, 'Car Rental' name, 'truck' icon UNION ALL SELECT 'INS', 'Insurance', 'shield') x WHERE s.code = 'FINANCE';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'CAR' mc, 'CAR.BOOKING' code, 'Bookings and Returns' name, '/car-hire' route, 1 ord
      UNION ALL SELECT 'CAR','CAR.RATE','Cars and Rates','/m/car-rates',2 UNION ALL SELECT 'CAR','CAR.LIST','Car Rental Lists','/m/car-lists',3
      UNION ALL SELECT 'INS','INS.POLICY','Policies and Premiums','/insurance',1 UNION ALL SELECT 'INS','INS.CLAIM','Claims','/m/insurance-claims',2
      UNION ALL SELECT 'INS','INS.INSURER','Insurers','/m/insurers',3 UNION ALL SELECT 'INS','INS.LIST','Insurance Lists','/m/insurance-lists',4) x ON x.mc = m.code;
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('CAR.BOOKING','VIEW,CREATE,EDIT'),('CAR.RATE','VIEW,CREATE,EDIT'),('CAR.LIST','VIEW,CREATE,EDIT'),
  ('INS.POLICY','VIEW,CREATE,EDIT'),('INS.CLAIM','VIEW,CREATE,EDIT'),('INS.INSURER','VIEW,CREATE,EDIT'),('INS.LIST','VIEW,CREATE,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id WHERE o.name = 'SEC.ROLE.CREATE' AND NOT rp.is_deleted) r
JOIN permission n ON n.name LIKE 'CAR.%' OR n.name LIKE 'INS.%';

INSERT INTO billing_addon (code, name, monthly_price, description, active, module_code) VALUES
('MOD_CAR','Car rental module',30,'Bookings, check-out and return, deposits and invoices',1,'CAR'),
('MOD_INS','Insurance module',35,'Policies, premiums, commission, insurer payments and claims',1,'INS');
