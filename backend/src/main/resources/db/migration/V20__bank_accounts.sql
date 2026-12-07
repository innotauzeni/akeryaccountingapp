-- The register of a company's banks, cash boxes and mobile wallets. Each has its own ledger account.
CREATE TABLE bank_account (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NULL,
  account_type VARCHAR(6) NOT NULL, bank_name VARCHAR(100) NOT NULL, bank_branch VARCHAR(100), account_name VARCHAR(150) NOT NULL,
  account_number VARCHAR(40), swift_code VARCHAR(20), currency_code CHAR(3) NOT NULL, account_id BIGINT NOT NULL,
  show_on_invoices BOOLEAN NOT NULL DEFAULT FALSE, active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uk_bank_ledger (account_id), KEY ix_bank_company (company_id),
  FOREIGN KEY (account_id) REFERENCES account(id)
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,group_name,uuid,created_at)
SELECT m.id, 'CSH.BANK', 'Bank Accounts', '/m/bank-accounts', -4, 'Cashbook Management', UUID(), NOW(6) FROM system_module m WHERE m.code = 'FIN';
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM sub_module s JOIN system_action a ON a.code IN ('VIEW','CREATE','EDIT','EXPORT') JOIN system_module m ON m.id = s.module_id
WHERE s.code = 'CSH.BANK';
