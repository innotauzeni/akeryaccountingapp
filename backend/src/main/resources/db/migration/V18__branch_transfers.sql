-- Transfers between branches are now sent by one branch and confirmed by the other.
ALTER TABLE stock_document ADD from_account_id BIGINT NULL, ADD to_account_id BIGINT NULL, ADD currency_code CHAR(3) NULL,
  ADD amount DECIMAL(19,4) NULL, ADD exchange_rate DECIMAL(19,10) NULL, ADD received_date DATE NULL, ADD received_by VARCHAR(190) NULL;
CREATE TABLE stock_transfer_line (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, document_id BIGINT NOT NULL, product_id BIGINT NOT NULL,
  quantity DECIMAL(19,4) NOT NULL, stock_value DECIMAL(19,4) NOT NULL, received DECIMAL(19,4) NULL,
  FOREIGN KEY (document_id) REFERENCES stock_document(id), FOREIGN KEY (product_id) REFERENCES product(id)
);
UPDATE stock_document SET status = 'RECEIVED', received_date = document_date WHERE kind = 'TRANSFER' AND status = 'POSTED';

INSERT INTO posting_key VALUES ('CASH_TRANSFER','Inter-branch money clearing','1900',14);
INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES
('MONEY_TRANSFER','Branch money transfer','BMT/{BRANCH}/{YYYY}/{SEQ:5}','YEAR',NULL,NULL);

INSERT INTO system_action (code, name, sort_order, sentence, uuid, created_at)
VALUES ('RECEIVE','Receive',14,'Confirm what has arrived in {screen}', UUID(), NOW(6));

INSERT INTO sub_module (module_id,code,name,route,sort_order,group_name,uuid,created_at)
SELECT m.id, 'CSH.BRANCH', 'Branch Money Transfers', '/cash/branch-transfers', 1, 'Cashbook Management', UUID(), NOW(6)
FROM system_module m WHERE m.code = 'FIN';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, 'RPT.TRANSFER', 'Transfer Report', '/reports/transfers', 5, UUID(), NOW(6) FROM system_module m WHERE m.code = 'RPT';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('CSH.BRANCH','VIEW,CREATE,REVERSE,RECEIVE'),('RPT.TRANSFER','VIEW,EXPORT'),('INV.TRANSFER','RECEIVE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- Whoever could send a stock transfer can also confirm one arriving.
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'INV.TRANSFER.CREATE'
JOIN permission n ON n.name = 'INV.TRANSFER.RECEIVE' WHERE NOT rp.is_deleted;
