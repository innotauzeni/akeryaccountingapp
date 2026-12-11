-- First in, first out stock costing, as an option beside weighted average. Layers only exist for companies that switch it on.
CREATE TABLE stock_layer (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL, product_id BIGINT NOT NULL,
  received_on DATE NOT NULL, source_type VARCHAR(30) NOT NULL, source_id BIGINT NOT NULL, quantity_in DECIMAL(19,4) NOT NULL, quantity_left DECIMAL(19,4) NOT NULL,
  value_in DECIMAL(19,4) NOT NULL, value_left DECIMAL(19,4) NOT NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_layer_open (branch_id, product_id, quantity_left, received_on, id), KEY ix_layer_source (source_type, source_id)
);
-- Which layers a document took stock from, so cancelling it can put the stock back where it came from
CREATE TABLE stock_layer_use (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, source_type VARCHAR(30) NOT NULL, source_id BIGINT NOT NULL, layer_id BIGINT NOT NULL,
  quantity DECIMAL(19,4) NOT NULL, value DECIMAL(19,4) NOT NULL, KEY ix_layer_use (source_type, source_id)
);
INSERT INTO setting_definition (setting_key, group_name, label, value_type, default_value, sort_order, options, help) VALUES
('inventory.costMethod','Inventory','How stock is costed','SELECT','AVERAGE',21,'AVERAGE:Weighted average|FIFO:First in, first out',
 'Cost of goods sold is the average cost, or the cost of the oldest stock first. Change it only at the start of a period.');
