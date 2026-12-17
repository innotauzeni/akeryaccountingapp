-- Each organisation gets only what it chose (none recorded = everything, as before), and the till can hand change back in other ways.

CREATE TABLE tenant_module (tenant_id BIGINT NOT NULL, choice VARCHAR(20) NOT NULL, PRIMARY KEY (tenant_id, choice));

ALTER TABLE payment_method ADD COLUMN gives_change BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE pos_change (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, sale_id BIGINT NOT NULL, method VARCHAR(60) NOT NULL, amount DECIMAL(19,4) NOT NULL,
    reference VARCHAR(60) NULL, voucher_code VARCHAR(20) NULL, journal_id BIGINT NULL, KEY ix_pos_change_sale (sale_id)
);
