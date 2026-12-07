CREATE TABLE account_category (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, account_type VARCHAR(10) NOT NULL, name VARCHAR(60) NOT NULL UNIQUE, sort_order INT NOT NULL
);
INSERT INTO account_category (account_type,name,sort_order) VALUES
('ASSET','Current assets',1),('ASSET','Non-current assets',2),
('LIABILITY','Current liabilities',3),('LIABILITY','Non-current liabilities',4),
('EQUITY','Equity',5),
('INCOME','Revenue',6),('INCOME','Other income',7),
('EXPENSE','Cost of sales',8),('EXPENSE','Operating expenses',9),('EXPENSE','Other expenses',10);

ALTER TABLE account ADD category_id BIGINT NULL, ADD description VARCHAR(250) NULL, ADD locked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD FOREIGN KEY (category_id) REFERENCES account_category(id);
ALTER TABLE account_template ADD category VARCHAR(60) NULL;

UPDATE account_template SET category = CASE
  WHEN account_type = 'ASSET' AND code IN ('1500','1590') THEN 'Non-current assets'
  WHEN account_type = 'ASSET' THEN 'Current assets'
  WHEN account_type = 'LIABILITY' AND code = '2700' THEN 'Non-current liabilities'
  WHEN account_type = 'LIABILITY' THEN 'Current liabilities'
  WHEN account_type = 'EQUITY' THEN 'Equity'
  WHEN account_type = 'INCOME' AND code IN ('4800','4900') THEN 'Other income'
  WHEN account_type = 'INCOME' THEN 'Revenue'
  WHEN code IN ('5000','5100') THEN 'Cost of sales'
  WHEN code = '6800' THEN 'Other expenses'
  ELSE 'Operating expenses' END;

-- Existing charts that came from the template get the same sub-type.
UPDATE account a JOIN account_template t ON t.code = a.code AND t.account_type = a.account_type
  JOIN account_category c ON c.name = t.category SET a.category_id = c.id;
