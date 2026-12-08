-- A debit note to a customer adds to what an invoice already charged. (AP.DEBIT is the one raised on suppliers.)
INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES
('SALES_DEBIT','Customer debit note','CDN/{BRANCH}/{YYYY}/{SEQ:5}','YEAR','AR.DEBIT.APPROVE','/trade/customer-debit-notes');

-- Beside credit notes.
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'AR.DEBIT', 'Customer Debit Notes', '/trade/customer-debit-notes', s.sort_order, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'AR.CREDIT';

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('AR.DEBIT','VIEW,CREATE,EDIT,DELETE,SUBMIT,APPROVE,POST,REVERSE,PRINT,EXPORT,FISCALISE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
