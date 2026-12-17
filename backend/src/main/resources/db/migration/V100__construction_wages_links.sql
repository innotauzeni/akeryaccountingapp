-- Site wages with PAYE and NSSA, linked programme activities, and subcontract cost recognised when the work is certified.
ALTER TABLE con_worker ADD COLUMN deduct_statutory BOOLEAN NOT NULL DEFAULT TRUE, ADD COLUMN nssa_number VARCHAR(40) NULL;

CREATE TABLE con_wage_pay (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, worker_id BIGINT NOT NULL, paid_on DATE NOT NULL, pay_month CHAR(7) NOT NULL,
    statutory BOOLEAN NOT NULL, gross DECIMAL(19,4) NOT NULL, nssa_employee DECIMAL(19,4) NOT NULL, paye DECIMAL(19,4) NOT NULL, aids_levy DECIMAL(19,4) NOT NULL,
    net DECIMAL(19,4) NOT NULL, nssa_employer DECIMAL(19,4) NOT NULL, training_levy DECIMAL(19,4) NOT NULL, journal_id BIGINT NOT NULL,
    KEY ix_con_wage_pay (company_id, pay_month, worker_id)
);

CREATE TABLE con_task_link (task_id BIGINT NOT NULL, after_task_id BIGINT NOT NULL, PRIMARY KEY (task_id, after_task_id));

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('2294','Subcontract work certified, not yet billed','LIABILITY','2000',1,NULL);
INSERT INTO posting_key (code, name, default_account_code, sort_order) VALUES ('CON_SUB_ACCRUED','Subcontract work certified, not yet billed','2294',72);
