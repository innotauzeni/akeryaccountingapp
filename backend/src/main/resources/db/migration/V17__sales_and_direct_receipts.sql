-- Plainer names for the buying documents
UPDATE sub_module SET name = 'Purchase Receipts' WHERE code = 'AP.GRN';
UPDATE sub_module SET name = 'Purchase Invoices' WHERE code = 'AP.BILL';
UPDATE permission SET display_name = REPLACE(display_name, 'Goods Received', 'Purchase Receipts') WHERE name LIKE 'AP.GRN.%';
UPDATE permission SET display_name = REPLACE(display_name, 'Supplier Bills', 'Purchase Invoices') WHERE name LIKE 'AP.BILL.%';
UPDATE document_type SET name = 'Purchase receipt' WHERE code = 'GOODS_RECEIPT';
UPDATE document_type SET name = 'Purchase invoice' WHERE code = 'PURCHASE_BILL';

-- A receipt without an order is recorded against a hidden one made for it
ALTER TABLE purchase_order ADD direct BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE sales_order (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  kind VARCHAR(5) NOT NULL, order_number VARCHAR(60), customer_id BIGINT NOT NULL, order_date DATE NOT NULL, expected_date DATE,
  currency_code CHAR(3) NOT NULL, exchange_rate DECIMAL(19,10) NOT NULL, notes VARCHAR(500), quote_id BIGINT NULL,
  net_total DECIMAL(19,4) NOT NULL, tax_total DECIMAL(19,4) NOT NULL, total DECIMAL(19,4) NOT NULL, base_total DECIMAL(19,4) NOT NULL,
  status VARCHAR(10) NOT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  KEY ix_sales_order (company_id, kind, order_date), FOREIGN KEY (customer_id) REFERENCES party(id)
);
CREATE TABLE sales_order_line (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, order_id BIGINT NOT NULL, line_no INT NOT NULL, product_id BIGINT NULL,
  description VARCHAR(250) NOT NULL, quantity DECIMAL(19,4) NOT NULL, unit_price DECIMAL(19,4) NOT NULL,
  discount_percent DECIMAL(9,4) NOT NULL DEFAULT 0, tax_code_id BIGINT NULL, net DECIMAL(19,4) NOT NULL, tax DECIMAL(19,4) NOT NULL,
  delivered DECIMAL(19,4) NOT NULL DEFAULT 0,
  FOREIGN KEY (order_id) REFERENCES sales_order(id), FOREIGN KEY (product_id) REFERENCES product(id)
);
CREATE TABLE delivery_note (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  delivery_number VARCHAR(60) NOT NULL, order_id BIGINT NOT NULL, delivery_date DATE NOT NULL, reference VARCHAR(60),
  status VARCHAR(10) NOT NULL, journal_id BIGINT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  KEY ix_delivery (company_id, delivery_date), FOREIGN KEY (order_id) REFERENCES sales_order(id), FOREIGN KEY (journal_id) REFERENCES journal(id)
);
CREATE TABLE delivery_note_line (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, delivery_id BIGINT NOT NULL, order_line_id BIGINT NOT NULL, quantity DECIMAL(19,4) NOT NULL,
  FOREIGN KEY (delivery_id) REFERENCES delivery_note(id), FOREIGN KEY (order_line_id) REFERENCES sales_order_line(id)
);
ALTER TABLE trade_document ADD delivery_note_id BIGINT NULL, ADD FOREIGN KEY (delivery_note_id) REFERENCES delivery_note(id);

INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES
('SALES_QUOTE','Quotation','QUO/{BRANCH}/{YYYY}/{SEQ:5}','YEAR',NULL,NULL),
('SALES_ORDER','Sales order','SO/{BRANCH}/{YYYY}/{SEQ:5}','YEAR','AR.ORDER.APPROVE','/sales/orders'),
('DELIVERY_NOTE','Delivery note','DN/{BRANCH}/{YYYY}/{SEQ:5}','YEAR',NULL,NULL);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, 0, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'AR.QUOTE' code,'Quotations' name,'/sales/quotations' route
      UNION ALL SELECT 'AR.ORDER','Sales Orders','/sales/orders'
      UNION ALL SELECT 'AR.DELIVERY','Delivery Notes','/sales/deliveries') x ON m.code = 'AR';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('AR.QUOTE','VIEW,CREATE,EDIT,DELETE,POST,REVERSE,PRINT'),
('AR.ORDER','VIEW,CREATE,EDIT,DELETE,SUBMIT,APPROVE,POST,REVERSE,PRINT'),('AR.DELIVERY','VIEW,CREATE,REVERSE,PRINT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
