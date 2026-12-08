CREATE TABLE investment (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  number VARCHAR(60) NOT NULL, investment_type VARCHAR(20) NOT NULL, institution VARCHAR(150) NOT NULL, description VARCHAR(250),
  currency_code CHAR(3) NOT NULL, cost DECIMAL(19,4) NOT NULL, carrying DECIMAL(19,4) NOT NULL, base_carrying DECIMAL(19,4) NOT NULL,
  income DECIMAL(19,4) NOT NULL DEFAULT 0, annual_rate DECIMAL(9,4) NOT NULL, start_date DATE NOT NULL, maturity_date DATE NULL,
  status VARCHAR(10) NOT NULL, account_id BIGINT NOT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  KEY ix_investment (company_id, status)
);
CREATE TABLE investment_movement (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, investment_id BIGINT NOT NULL, movement_date DATE NOT NULL, kind VARCHAR(10) NOT NULL,
  amount DECIMAL(19,4) NOT NULL, carrying_change DECIMAL(19,4) NOT NULL, base_change DECIMAL(19,4) NOT NULL, income_change DECIMAL(19,4) NOT NULL,
  note VARCHAR(250), status VARCHAR(10) NOT NULL, journal_id BIGINT NOT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  FOREIGN KEY (investment_id) REFERENCES investment(id), FOREIGN KEY (journal_id) REFERENCES journal(id)
);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('1550','Investments','ASSET','1000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '1500') x)),
('4895','Investment income and gains','INCOME','4000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '4900') x)),
('6770','Investment losses','EXPENSE','6000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '6700') x));
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t
JOIN account s ON s.code = CASE t.code WHEN '1550' THEN '1500' WHEN '4895' THEN '4900' ELSE '6700' END AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code IN ('1550','4895','6770') AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES
('INVESTMENTS','Investments held','1550',28),('INVESTMENT_INCOME','Investment income and gains','4895',29),('INVESTMENT_LOSS','Investment losses','6770',30);
INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES
('INVESTMENT','Investment','INVT/{YYYY}/{SEQ:4}','YEAR',NULL,NULL);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, 'FIN.INVEST', 'Investments', '/investments', 5, UUID(), NOW(6) FROM system_module m WHERE m.code = 'FIN';
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM sub_module s JOIN system_action a ON a.code IN ('VIEW','CREATE','POST','REVERSE') JOIN system_module m ON m.id = s.module_id
WHERE s.code = 'FIN.INVEST';
