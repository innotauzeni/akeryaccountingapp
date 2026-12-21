-- Farm wages with PAYE and NSSA held back for employees, worked on the month's pay so far (the same way as site wages).
ALTER TABLE agr_worker ADD COLUMN deduct_statutory BOOLEAN NOT NULL DEFAULT TRUE, ADD COLUMN nssa_number VARCHAR(40) NULL;
CREATE TABLE agr_wage_pay (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, worker_id BIGINT NOT NULL, paid_on DATE NOT NULL, pay_month CHAR(7) NOT NULL,
    statutory BOOLEAN NOT NULL, gross DECIMAL(19,4) NOT NULL, nssa_employee DECIMAL(19,4) NOT NULL, paye DECIMAL(19,4) NOT NULL, aids_levy DECIMAL(19,4) NOT NULL,
    net DECIMAL(19,4) NOT NULL, nssa_employer DECIMAL(19,4) NOT NULL, training_levy DECIMAL(19,4) NOT NULL, journal_id BIGINT NOT NULL,
    KEY ix_agr_wage_pay (company_id, pay_month, worker_id)
);
