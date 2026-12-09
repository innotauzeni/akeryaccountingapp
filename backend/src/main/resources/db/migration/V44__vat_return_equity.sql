-- Tax on cash-book entries (Spend Money, Receive Money) kept per line so the VAT return can include them.
-- Entries made before this change have no rows here: they are not in the return.
CREATE TABLE cash_tax_line (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, document_id BIGINT NOT NULL, tax_code_id BIGINT NOT NULL,
  net DECIMAL(19,4) NOT NULL, tax DECIMAL(19,4) NOT NULL, base_net DECIMAL(19,4) NOT NULL, base_tax DECIMAL(19,4) NOT NULL,
  KEY ix_cash_tax (document_id), FOREIGN KEY (document_id) REFERENCES cash_document(id)
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, x.code, x.name, x.route, s.sort_order + 1, UUID(), NOW(6) FROM sub_module s
JOIN (SELECT 'RPT.VAT' code, 'VAT Return' name, '/reports/vat' route UNION ALL SELECT 'RPT.EQUITY', 'Changes in Equity', '/reports/equity') x
WHERE s.code = 'RPT.TRIAL';

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('RPT.VAT','VIEW,EXPORT'), ('RPT.EQUITY','VIEW,EXPORT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
