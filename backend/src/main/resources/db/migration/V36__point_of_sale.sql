-- Counter sales. Each sale is an ordinary invoice with its receipts; these tables hold the till side of it.
CREATE TABLE pos_till (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  name VARCHAR(60) NOT NULL, cash_account_id BIGINT NOT NULL, customer_id BIGINT NOT NULL, prices_include_tax BOOLEAN NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uk_till (branch_id, name), FOREIGN KEY (branch_id) REFERENCES branch(id), FOREIGN KEY (cash_account_id) REFERENCES account(id),
  FOREIGN KEY (customer_id) REFERENCES party(id)
);
CREATE TABLE pos_shift (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, till_id BIGINT NOT NULL, status VARCHAR(6) NOT NULL,
  opening_float DECIMAL(19,4) NOT NULL, opened_by VARCHAR(190), opened_at DATETIME(6) NOT NULL,
  counted DECIMAL(19,4), expected DECIMAL(19,4), difference DECIMAL(19,4), journal_id BIGINT, note VARCHAR(250),
  closed_by VARCHAR(190), closed_at DATETIME(6),
  KEY ix_shift (till_id, status), FOREIGN KEY (till_id) REFERENCES pos_till(id), FOREIGN KEY (journal_id) REFERENCES journal(id)
);
CREATE TABLE pos_sale (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, shift_id BIGINT NOT NULL, invoice_id BIGINT NOT NULL,
  client_ref VARCHAR(40) NOT NULL, total DECIMAL(19,4) NOT NULL, tendered DECIMAL(19,4) NOT NULL, change_given DECIMAL(19,4) NOT NULL,
  voided BOOLEAN NOT NULL DEFAULT FALSE, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uk_sale_ref (tenant_id, client_ref), KEY ix_sale_invoice (invoice_id),
  FOREIGN KEY (shift_id) REFERENCES pos_shift(id), FOREIGN KEY (invoice_id) REFERENCES trade_document(id)
);
CREATE TABLE pos_sale_payment (
  sale_id BIGINT NOT NULL, method VARCHAR(60) NOT NULL, cash BOOLEAN NOT NULL, amount DECIMAL(19,4) NOT NULL, payment_id BIGINT NOT NULL,
  FOREIGN KEY (sale_id) REFERENCES pos_sale(id), FOREIGN KEY (payment_id) REFERENCES payment(id)
);

INSERT INTO posting_key VALUES ('POS_DIFFERENCE','Point of sale till differences','6760',26);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'POS.SALE', 'Point of Sale', '/pos', 0, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'AR.QUOTE';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'POS.TILL', 'Tills & Cash-up (POS)', '/pos/tills', 0, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'AR.QUOTE';

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
-- POS.SALE.EDIT is the right to change a price or give a discount.
INSERT INTO seed VALUES ('POS.SALE','VIEW,CREATE,EDIT,REVERSE'), ('POS.TILL','VIEW,CREATE,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
