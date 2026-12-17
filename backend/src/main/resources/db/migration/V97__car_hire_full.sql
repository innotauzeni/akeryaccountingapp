-- Car rental, complete: terms and signatures, quotations, seasonal and corporate rates, extensions and car swaps,
-- documents and photos, blocked customers, traffic fines.

CREATE TABLE car_setting (company_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, terms TEXT NULL, excess DECIMAL(19,4) NOT NULL DEFAULT 0, min_age INT NOT NULL DEFAULT 23);

ALTER TABLE car_booking
    ADD COLUMN quote_until DATE NULL, ADD COLUMN pickup_place VARCHAR(150) NULL, ADD COLUMN return_place VARCHAR(150) NULL,
    ADD COLUMN id_number VARCHAR(40) NULL, ADD COLUMN driver_phone VARCHAR(40) NULL, ADD COLUMN second_driver VARCHAR(150) NULL,
    ADD COLUMN excess DECIMAL(19,4) NOT NULL DEFAULT 0, ADD COLUMN rate_name VARCHAR(80) NULL, ADD COLUMN km_before INT NOT NULL DEFAULT 0;

CREATE TABLE car_price_rule (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(80) NOT NULL,
    customer_id BIGINT NULL, category VARCHAR(40) NULL, vehicle_id BIGINT NULL, starts_on DATE NULL, ends_on DATE NULL,
    daily DECIMAL(19,4) NOT NULL, weekly DECIMAL(19,4) NULL, active BOOLEAN NOT NULL DEFAULT TRUE, KEY ix_car_rule (company_id)
);
CREATE TABLE car_event (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, booking_id BIGINT NOT NULL, kind VARCHAR(12) NOT NULL, detail VARCHAR(300) NULL,
    actor VARCHAR(190) NOT NULL, at DATETIME(6) NOT NULL, KEY ix_car_event (booking_id)
);
CREATE TABLE car_signature (booking_id BIGINT NOT NULL, moment VARCHAR(4) NOT NULL, name VARCHAR(150) NOT NULL, image MEDIUMTEXT NOT NULL, at DATETIME(6) NOT NULL, PRIMARY KEY (booking_id, moment));
CREATE TABLE car_file (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, booking_id BIGINT NOT NULL, kind VARCHAR(10) NOT NULL,
    file_id BIGINT NOT NULL, file_name VARCHAR(255) NOT NULL, note VARCHAR(200) NULL, uploaded_by VARCHAR(190) NOT NULL, uploaded_at DATETIME(6) NOT NULL,
    KEY ix_car_file (booking_id)
);
CREATE TABLE car_block (company_id BIGINT NOT NULL, customer_id BIGINT NOT NULL, tenant_id BIGINT NOT NULL, reason VARCHAR(300) NOT NULL, PRIMARY KEY (company_id, customer_id));
CREATE TABLE car_fine (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, vehicle_id BIGINT NOT NULL, booking_id BIGINT NULL,
    kind VARCHAR(40) NOT NULL, happened_on DATETIME NOT NULL, reference VARCHAR(60) NULL, amount DECIMAL(19,4) NOT NULL, admin_fee DECIMAL(19,4) NOT NULL DEFAULT 0,
    status VARCHAR(10) NOT NULL DEFAULT 'OPEN', invoice_id BIGINT NULL, created_at DATETIME(6) NOT NULL, KEY ix_car_fine (company_id, status)
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'CAR.PRICE', 'Seasonal and Corporate Rates', '/m/car-price-rules', 2, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'CAR.RATE';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('CAR.PRICE','VIEW,CREATE,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id WHERE o.name = 'CAR.RATE.CREATE' AND NOT rp.is_deleted) r
JOIN permission n ON n.name LIKE 'CAR.PRICE.%';
