-- Batches: stock of chosen products is also kept per batch (lot), with an expiry date, so goods can be used oldest-first
-- and traced from the supplier or the production order to the customer.
ALTER TABLE product ADD COLUMN track_batches TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE mfg_bom ADD COLUMN shelf_life_days INT NULL;
ALTER TABLE mfg_bom_output ADD COLUMN shelf_life_days INT NULL;

CREATE TABLE stock_batch (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL, product_id BIGINT NOT NULL,
  batch_number VARCHAR(60) NOT NULL, expiry_date DATE NULL, received_date DATE NOT NULL,
  quantity_in DECIMAL(19,4) NOT NULL, quantity DECIMAL(19,4) NOT NULL,
  source_type VARCHAR(20) NOT NULL, source_id BIGINT NOT NULL, notes VARCHAR(250), created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uk_batch (tenant_id, branch_id, product_id, batch_number), KEY ix_batch_product (product_id, branch_id), KEY ix_batch_source (source_type, source_id)
);

-- Every change to a batch, with the document that caused it
CREATE TABLE batch_movement (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, batch_id BIGINT NOT NULL, source_type VARCHAR(20) NOT NULL, source_id BIGINT NOT NULL,
  document_number VARCHAR(60) NOT NULL, movement_date DATE NOT NULL, quantity DECIMAL(19,4) NOT NULL, reversal TINYINT(1) NOT NULL DEFAULT 0,
  KEY ix_bm_batch (batch_id), KEY ix_bm_source (source_type, source_id), FOREIGN KEY (batch_id) REFERENCES stock_batch(id)
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'PRD.BATCH', 'Batches', '/stock/batches', s.sort_order + 1, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'PRD.WAREHOUSE';

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('PRD.BATCH','VIEW,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
