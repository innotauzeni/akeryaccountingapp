-- Fleet and Logistics, tied into the accounts. Every cost can reach the books either by being paid from a bank, cash or payable account (a journal) or by being put on a supplier's
-- bill (a draft bill to review and post); a cost entered without either can be posted later. A hired-in carrier's charge becomes a supplier bill, freight can carry VAT, a settled claim
-- becomes a credit note, and a vehicle can be a fixed asset whose depreciation lands on the vehicle's own cost centre.
ALTER TABLE fleet_fuel ADD COLUMN document_id BIGINT NULL;
ALTER TABLE fleet_service ADD COLUMN document_id BIGINT NULL;
ALTER TABLE logistics_expense ADD COLUMN document_id BIGINT NULL;
ALTER TABLE logistics_job ADD COLUMN tax_code_id BIGINT NULL, ADD COLUMN carrier_document_id BIGINT NULL;
ALTER TABLE logistics_rate ADD COLUMN tax_code_id BIGINT NULL;
ALTER TABLE logistics_claim ADD COLUMN credit_note_id BIGINT NULL;
ALTER TABLE fixed_asset ADD COLUMN cost_centre_id BIGINT NULL;
ALTER TABLE fleet_vehicle ADD COLUMN asset_id BIGINT NULL;

-- what hired-in carriers charge is an expense of its own
INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('6440','Subcontracted haulage','EXPENSE','6400',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '6400') x));
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t JOIN account s ON s.code = '6400' AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code = '6440' AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES ('LOGISTICS_SUBCONTRACT','Subcontracted haulage','6440',53);
