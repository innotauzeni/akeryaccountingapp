ALTER TABLE party
  ADD customer_type VARCHAR(12) NOT NULL DEFAULT 'Business', ADD trading_as VARCHAR(150), ADD contact_name VARCHAR(150),
  ADD contact_title VARCHAR(80), ADD city VARCHAR(80), ADD state VARCHAR(80), ADD postal_code VARCHAR(20), ADD country VARCHAR(80),
  ADD registration_number VARCHAR(40), ADD website VARCHAR(190), ADD industry VARCHAR(80), ADD bp_number VARCHAR(40);

INSERT INTO posting_key VALUES ('OPENING_BALANCE','Contra account for opening balances','3200',9);

-- Fiscalisation gets its own main menu.
INSERT INTO system_module (section_id,code,name,icon,sort_order,uuid,created_at)
SELECT id,'FIS','Fiscalisation','qr',8,UUID(),NOW(6) FROM section_module WHERE code='FINANCE';
UPDATE sub_module SET module_id = (SELECT id FROM system_module WHERE code='FIS'), sort_order = 2 WHERE code='SET.FISCAL';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT id,'FIS.RECEIPT','Fiscal Receipts','/m/fiscal-receipts',1,UUID(),NOW(6) FROM system_module WHERE code='FIS';
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), 'Fiscalisation', UUID(), NOW(6)
FROM sub_module s JOIN system_action a ON a.code IN ('VIEW','EXPORT') WHERE s.code='FIS.RECEIPT';
INSERT IGNORE INTO role_menu (tenant_id,role_id,system_module_id,uuid,created_at)
SELECT DISTINCT rp.tenant_id, rp.role_id, s.module_id, UUID(), NOW(6) FROM role_permission rp
JOIN permission p ON p.id = rp.permission_id JOIN sub_module s ON s.id = p.sub_module_id;
