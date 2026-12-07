ALTER TABLE product ADD track_stock BOOLEAN NOT NULL DEFAULT FALSE, ADD reorder_level DECIMAL(19,4) NULL;

CREATE TABLE stock_balance (
  branch_id BIGINT NOT NULL, product_id BIGINT NOT NULL, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  quantity DECIMAL(19,4) NOT NULL DEFAULT 0, stock_value DECIMAL(19,4) NOT NULL DEFAULT 0,
  PRIMARY KEY (branch_id, product_id), KEY ix_balance (company_id, product_id), FOREIGN KEY (product_id) REFERENCES product(id)
);
CREATE TABLE stock_movement (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  product_id BIGINT NOT NULL, movement_date DATE NOT NULL, source_type VARCHAR(20) NOT NULL, source_id BIGINT NOT NULL,
  document_number VARCHAR(60), reversal BOOLEAN NOT NULL DEFAULT FALSE,
  quantity DECIMAL(19,4) NOT NULL, stock_value DECIMAL(19,4) NOT NULL,
  balance_quantity DECIMAL(19,4) NOT NULL, balance_value DECIMAL(19,4) NOT NULL,
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  KEY ix_movement (company_id, product_id, id), KEY ix_movement_source (source_type, source_id),
  FOREIGN KEY (product_id) REFERENCES product(id)
);

CREATE TABLE purchase_order (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  order_number VARCHAR(60), supplier_id BIGINT NOT NULL, order_date DATE NOT NULL, expected_date DATE,
  currency_code CHAR(3) NOT NULL, exchange_rate DECIMAL(19,10) NOT NULL, notes VARCHAR(500),
  net_total DECIMAL(19,4) NOT NULL, tax_total DECIMAL(19,4) NOT NULL, total DECIMAL(19,4) NOT NULL, base_total DECIMAL(19,4) NOT NULL,
  status VARCHAR(10) NOT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  KEY ix_order (company_id, order_date), FOREIGN KEY (supplier_id) REFERENCES party(id)
);
CREATE TABLE purchase_order_line (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, order_id BIGINT NOT NULL, line_no INT NOT NULL, product_id BIGINT NULL,
  description VARCHAR(250) NOT NULL, quantity DECIMAL(19,4) NOT NULL, unit_price DECIMAL(19,4) NOT NULL, tax_code_id BIGINT NULL,
  net DECIMAL(19,4) NOT NULL, tax DECIMAL(19,4) NOT NULL, received DECIMAL(19,4) NOT NULL DEFAULT 0,
  FOREIGN KEY (order_id) REFERENCES purchase_order(id), FOREIGN KEY (product_id) REFERENCES product(id)
);

CREATE TABLE goods_receipt (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  receipt_number VARCHAR(60) NOT NULL, order_id BIGINT NOT NULL, receipt_date DATE NOT NULL, delivery_note VARCHAR(60),
  exchange_rate DECIMAL(19,10) NOT NULL, base_total DECIMAL(19,4) NOT NULL, status VARCHAR(10) NOT NULL, journal_id BIGINT NOT NULL,
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  KEY ix_receipt (company_id, receipt_date), FOREIGN KEY (order_id) REFERENCES purchase_order(id), FOREIGN KEY (journal_id) REFERENCES journal(id)
);
CREATE TABLE goods_receipt_line (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, receipt_id BIGINT NOT NULL, order_line_id BIGINT NOT NULL,
  quantity DECIMAL(19,4) NOT NULL, base_value DECIMAL(19,4) NOT NULL,
  FOREIGN KEY (receipt_id) REFERENCES goods_receipt(id), FOREIGN KEY (order_line_id) REFERENCES purchase_order_line(id)
);

-- Adjustments and transfers between branches
CREATE TABLE stock_document (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  kind VARCHAR(10) NOT NULL, document_number VARCHAR(60) NOT NULL, document_date DATE NOT NULL, to_branch_id BIGINT NULL,
  reason VARCHAR(250) NOT NULL, opening BOOLEAN NOT NULL DEFAULT FALSE, base_total DECIMAL(19,4) NOT NULL DEFAULT 0,
  status VARCHAR(10) NOT NULL, journal_id BIGINT NULL, to_journal_id BIGINT NULL,
  created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_stock_document (company_id, kind, document_date)
);

ALTER TABLE trade_document ADD goods_receipt_id BIGINT NULL, ADD stock_journal_id BIGINT NULL,
  ADD FOREIGN KEY (goods_receipt_id) REFERENCES goods_receipt(id), ADD FOREIGN KEY (stock_journal_id) REFERENCES journal(id);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('2150','Goods received not invoiced','LIABILITY','2000',TRUE,'Current liabilities'),
('5200','Stock adjustments and price differences','EXPENSE','5000',TRUE,'Cost of sales'),
('1910','Stock in transit between branches','ASSET','1000',TRUE,'Current assets');
-- Companies that already have a chart get the new accounts next to a similar one.
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t
JOIN account s ON s.code = CASE t.code WHEN '2150' THEN '2100' WHEN '5200' THEN '5100' ELSE '1900' END
  AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code IN ('2150','5200','1910')
  AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);

INSERT INTO posting_key VALUES
('INVENTORY','Stock (inventory)','1300',9),('COGS','Cost of goods sold','5100',10),
('GRNI','Goods received not yet invoiced','2150',11),('STOCK_ADJUSTMENT','Stock adjustments and price differences','5200',12),
('STOCK_TRANSFER','Stock in transit between branches','1910',13);

INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES
('PURCHASE_ORDER','Purchase order','PO/{BRANCH}/{YYYY}/{SEQ:5}','YEAR','AP.ORDER.APPROVE','/purchasing/orders'),
('GOODS_RECEIPT','Goods received note','GRN/{BRANCH}/{YYYY}/{SEQ:5}','YEAR',NULL,NULL),
('STOCK_ADJUST','Stock adjustment','ADJ/{BRANCH}/{YYYY}/{SEQ:5}','YEAR',NULL,NULL),
('STOCK_TRANSFER','Stock transfer','STT/{BRANCH}/{YYYY}/{SEQ:5}','YEAR',NULL,NULL);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'PRD' mc,'INV.STOCK' code,'Stock on Hand' name,'/inventory/stock' route,4 ord
      UNION ALL SELECT 'PRD','INV.ADJUST','Stock Adjustments','/inventory/adjustments',5
      UNION ALL SELECT 'PRD','INV.TRANSFER','Stock Transfers','/inventory/transfers',6
      UNION ALL SELECT 'AP','AP.ORDER','Purchase Orders','/purchasing/orders',0
      UNION ALL SELECT 'AP','AP.GRN','Goods Received','/purchasing/receipts',0) x ON x.mc = m.code;
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('INV.STOCK','VIEW,EXPORT'),('INV.ADJUST','VIEW,CREATE,REVERSE'),('INV.TRANSFER','VIEW,CREATE,REVERSE'),
('AP.ORDER','VIEW,CREATE,EDIT,DELETE,SUBMIT,APPROVE,POST,REVERSE,PRINT'),('AP.GRN','VIEW,CREATE,REVERSE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
