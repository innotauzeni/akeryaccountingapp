-- Retail at the till: card and mobile references, promotions and coupons, loyalty points, gift vouchers, selling on account, scale barcodes.

ALTER TABLE payment_method ADD COLUMN pos_kind VARCHAR(8) NOT NULL DEFAULT 'OTHER', ADD COLUMN needs_reference BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE pos_sale_payment ADD COLUMN reference VARCHAR(60) NULL, ADD COLUMN kind VARCHAR(8) NOT NULL DEFAULT 'MONEY', ADD COLUMN journal_id BIGINT NULL,
    MODIFY payment_id BIGINT NULL;

CREATE TABLE pos_retail_setting (
    company_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, loyalty_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    earn_rate DECIMAL(9,4) NOT NULL DEFAULT 1, point_value DECIMAL(9,4) NOT NULL DEFAULT 0.01, min_redeem DECIMAL(19,4) NOT NULL DEFAULT 100,
    scale_prefix VARCHAR(2) NULL
);
CREATE TABLE pos_promotion (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(80) NOT NULL, kind VARCHAR(10) NOT NULL,
    value DECIMAL(19,4) NULL, buy_qty INT NULL, get_qty INT NULL, product_id BIGINT NULL, category_id BIGINT NULL, coupon_code VARCHAR(30) NULL,
    starts_on DATE NULL, ends_on DATE NULL, from_time TIME NULL, to_time TIME NULL, weekdays VARCHAR(7) NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
    KEY ix_pos_promo (company_id)
);
CREATE TABLE pos_sale_promo (sale_id BIGINT NOT NULL, promotion_id BIGINT NOT NULL, name VARCHAR(80) NOT NULL, saved DECIMAL(19,4) NOT NULL, KEY ix_pos_sale_promo (sale_id));
CREATE TABLE pos_loyalty_member (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, party_id BIGINT NOT NULL, card_no VARCHAR(30) NOT NULL,
    points DECIMAL(19,4) NOT NULL DEFAULT 0, joined_at DATETIME(6) NOT NULL,
    UNIQUE KEY uq_pos_member_party (company_id, party_id), UNIQUE KEY uq_pos_member_card (company_id, card_no)
);
CREATE TABLE pos_loyalty_txn (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, member_id BIGINT NOT NULL, sale_id BIGINT NULL, points DECIMAL(19,4) NOT NULL, kind VARCHAR(8) NOT NULL,
    journal_id BIGINT NULL, at DATETIME(6) NOT NULL, KEY ix_pos_loyalty_sale (sale_id), KEY ix_pos_loyalty_member (member_id)
);
CREATE TABLE pos_voucher (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, code VARCHAR(20) NOT NULL, currency_code CHAR(3) NOT NULL,
    initial_amount DECIMAL(19,4) NOT NULL, balance DECIMAL(19,4) NOT NULL, expires_on DATE NULL, issued_by VARCHAR(190) NOT NULL, issued_at DATETIME(6) NOT NULL,
    journal_id BIGINT NULL, UNIQUE KEY uq_pos_voucher (company_id, code)
);
CREATE TABLE pos_voucher_txn (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, voucher_id BIGINT NOT NULL, sale_id BIGINT NULL, amount DECIMAL(19,4) NOT NULL, at DATETIME(6) NOT NULL, KEY ix_pos_voucher_sale (sale_id)
);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('2290','Gift vouchers not yet used','LIABILITY','2000',1,NULL), ('2291','Loyalty points owed to customers','LIABILITY','2000',1,NULL),
('6780','Loyalty rewards','EXPENSE','6000',1,NULL);
INSERT INTO posting_key (code, name, default_account_code, sort_order) VALUES
('POS_VOUCHERS','Gift vouchers not yet used','2290',54), ('POS_LOYALTY','Loyalty points owed','2291',55), ('POS_LOYALTY_COST','Loyalty rewards cost','6780',56);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM sub_module s
JOIN (SELECT 'POS.PROMO' code, 'Promotions & Coupons' name, '/m/pos-promotions' route, 1 ord UNION ALL SELECT 'POS.LOYALTY','Loyalty Members','/m/loyalty-members',1
      UNION ALL SELECT 'POS.VOUCHER','Gift Vouchers','/m/gift-vouchers',1 UNION ALL SELECT 'POS.RETAIL','Retail Settings (POS)','/pos/retail',1) x
WHERE s.code = 'POS.SALE';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('POS.PROMO','VIEW,CREATE,EDIT'),('POS.LOYALTY','VIEW,CREATE'),('POS.VOUCHER','VIEW'),('POS.RETAIL','VIEW,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
CREATE TEMPORARY TABLE grant_map (src VARCHAR(60), dst VARCHAR(60));
INSERT INTO grant_map SELECT 'POS.TILL.CREATE', name FROM permission WHERE name LIKE 'POS.PROMO.%' OR name LIKE 'POS.RETAIL.%' OR name LIKE 'POS.LOYALTY.%' OR name LIKE 'POS.VOUCHER.%';
INSERT INTO grant_map VALUES ('POS.SALE.CREATE','POS.LOYALTY.VIEW'),('POS.SALE.CREATE','POS.LOYALTY.CREATE'),('POS.SALE.CREATE','POS.VOUCHER.VIEW');
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id, o.name src FROM role_permission rp JOIN permission o ON o.id = rp.permission_id WHERE NOT rp.is_deleted AND o.name IN ('POS.TILL.CREATE','POS.SALE.CREATE')) r
JOIN grant_map g ON g.src = r.src JOIN permission n ON n.name = g.dst GROUP BY r.tenant_id, r.role_id, n.id;
DROP TEMPORARY TABLE grant_map;
