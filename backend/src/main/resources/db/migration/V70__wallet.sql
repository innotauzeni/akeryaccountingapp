-- A prepaid wallet for each organisation. Real money is paid to the system owner (cash, bank transfer, EcoCash and other mobile money);
-- the owner checks the proof and loads the amount to the wallet. The wallet then buys SMS and email credits.
CREATE TABLE payment_account (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, kind VARCHAR(20) NOT NULL, name VARCHAR(120) NOT NULL, bank_name VARCHAR(120) NULL, account_name VARCHAR(160) NULL,
  account_number VARCHAR(60) NOT NULL, branch VARCHAR(80) NULL, currency CHAR(3) NOT NULL DEFAULT 'USD', instructions VARCHAR(500) NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE, sort_order INT NOT NULL DEFAULT 0, created_at DATETIME(6) NOT NULL
);
CREATE TABLE tenant_wallet (
  tenant_id BIGINT PRIMARY KEY, balance DECIMAL(19,4) NOT NULL DEFAULT 0, updated_at DATETIME(6) NULL
);
CREATE TABLE wallet_topup (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, method VARCHAR(20) NOT NULL, payment_account_id BIGINT NULL,
  amount DECIMAL(19,2) NOT NULL, currency CHAR(3) NOT NULL DEFAULT 'USD', paid_on DATE NULL,
  reference VARCHAR(80) NOT NULL, ref_key VARCHAR(100) NOT NULL, statement_reference VARCHAR(80) NULL, statement_key VARCHAR(100) NULL,
  payer_name VARCHAR(120) NULL, payer_account VARCHAR(60) NULL, note VARCHAR(300) NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'PENDING', credited DECIMAL(19,4) NULL, decision_note VARCHAR(300) NULL, decided_by VARCHAR(190) NULL, decided_at DATETIME(6) NULL,
  created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_topup_ref (method, ref_key), UNIQUE KEY uq_topup_statement (payment_account_id, statement_key),
  KEY ix_topup_tenant (tenant_id, id), KEY ix_topup_status (status, id)
);
CREATE TABLE wallet_txn (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, kind VARCHAR(12) NOT NULL, amount DECIMAL(19,4) NOT NULL, balance_after DECIMAL(19,4) NOT NULL,
  description VARCHAR(200) NOT NULL, ref_type VARCHAR(20) NULL, ref_id BIGINT NULL, created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_wallet_txn (tenant_id, id)
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'PLT' mc,'PLT.WALLET' code,'Wallet Top-ups' name,'/platform/wallet' route,14 ord
      UNION ALL SELECT 'CUS','COM.WALLET','Wallet','/wallet',7) x ON x.mc = m.code;
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('PLT.WALLET','VIEW,EDIT'),('COM.WALLET','VIEW,CREATE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- whoever may send bulk email may see the wallet and top it up
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT DISTINCT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'COM.BULK.VIEW' JOIN permission n ON n.name = 'COM.WALLET.VIEW' WHERE NOT rp.is_deleted;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT DISTINCT rp.tenant_id, rp.role_id, n.id, UUID(), NOW(6) FROM role_permission rp
JOIN permission o ON o.id = rp.permission_id AND o.name = 'COM.BULK.CREATE' JOIN permission n ON n.name = 'COM.WALLET.CREATE' WHERE NOT rp.is_deleted;
