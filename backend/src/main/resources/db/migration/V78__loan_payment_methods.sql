-- How a loan was paid out and how each repayment was received: cash, EcoCash, bank transfer and so on, with the reference and who the money went to.
ALTER TABLE loan_application ADD COLUMN payment_method VARCHAR(60) NULL, ADD COLUMN disbursement_reference VARCHAR(60) NULL, ADD COLUMN disbursed_to VARCHAR(100) NULL;
ALTER TABLE loan_repayment ADD COLUMN payment_method VARCHAR(60) NULL;
