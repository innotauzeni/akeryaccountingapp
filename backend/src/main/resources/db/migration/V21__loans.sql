CREATE TABLE loan (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  loan_number VARCHAR(60) NOT NULL, direction VARCHAR(8) NOT NULL, counterparty VARCHAR(150) NOT NULL,
  currency_code CHAR(3) NOT NULL, principal DECIMAL(19,4) NOT NULL, annual_rate DECIMAL(9,4) NOT NULL, method VARCHAR(8) NOT NULL,
  months INT NOT NULL, start_date DATE NOT NULL, first_due_date DATE NOT NULL, notes VARCHAR(500),
  status VARCHAR(10) NOT NULL, exchange_rate DECIMAL(19,10), base_outstanding DECIMAL(19,4) NOT NULL DEFAULT 0,
  principal_account_id BIGINT NULL, journal_id BIGINT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  KEY ix_loan (company_id, direction), FOREIGN KEY (journal_id) REFERENCES journal(id)
);
CREATE TABLE loan_instalment (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, loan_id BIGINT NOT NULL, instalment_no INT NOT NULL, due_date DATE NOT NULL,
  principal DECIMAL(19,4) NOT NULL, interest DECIMAL(19,4) NOT NULL,
  paid_date DATE NULL, paid_interest DECIMAL(19,4) NULL, base_principal DECIMAL(19,4) NULL, journal_id BIGINT NULL,
  UNIQUE KEY uk_instalment (loan_id, instalment_no), FOREIGN KEY (loan_id) REFERENCES loan(id), FOREIGN KEY (journal_id) REFERENCES journal(id)
);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('1350','Loans to others','ASSET','1000',TRUE,'Current assets'),
('4850','Interest income','INCOME','4000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '4900') x)),
('6750','Interest expense','EXPENSE','6000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '6700') x));
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t
JOIN account s ON s.code = CASE t.code WHEN '1350' THEN '1400' WHEN '4850' THEN '4900' ELSE '6700' END
  AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code IN ('1350','4850','6750')
  AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);

INSERT INTO posting_key VALUES
('LOAN_PAYABLE','Loans you owe','2700',15),('LOAN_RECEIVABLE','Loans owed to you','1350',16),
('INTEREST_EXPENSE','Interest on loans you owe','6750',17),('INTEREST_INCOME','Interest on loans owed to you','4850',18);
INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES
('LOAN','Loan','LN/{YYYY}/{SEQ:5}','YEAR',NULL,NULL);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, 'FIN.LOAN', 'Loans', '/loans', 4, UUID(), NOW(6) FROM system_module m WHERE m.code = 'FIN';
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM sub_module s JOIN system_action a ON a.code IN ('VIEW','CREATE','DELETE','POST','REVERSE','PRINT') JOIN system_module m ON m.id = s.module_id
WHERE s.code = 'FIN.LOAN';
