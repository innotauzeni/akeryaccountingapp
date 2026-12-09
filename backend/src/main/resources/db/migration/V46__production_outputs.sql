-- Production with several outputs (meat cuts, flour and bran, ...): extra products a recipe yields,
-- how the joint cost is shared, and what each order really produced and what each output cost.
ALTER TABLE mfg_bom ADD COLUMN allocation VARCHAR(10) NOT NULL DEFAULT 'QUANTITY';

CREATE TABLE mfg_bom_output (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, bom_id BIGINT NOT NULL, product_id BIGINT NOT NULL,
  role VARCHAR(2) NOT NULL, quantity DECIMAL(19,4) NOT NULL, unit_value DECIMAL(19,4) NOT NULL DEFAULT 0,
  KEY ix_bom_output (bom_id), FOREIGN KEY (bom_id) REFERENCES mfg_bom(id)
);

CREATE TABLE mfg_order_output (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, order_id BIGINT NOT NULL, product_id BIGINT NOT NULL,
  role VARCHAR(4) NOT NULL, quantity DECIMAL(19,4) NOT NULL, cost DECIMAL(19,4) NOT NULL,
  KEY ix_order_output (order_id), FOREIGN KEY (order_id) REFERENCES mfg_order(id)
);
