-- Point of sale, made robust: returns and refunds, cash paid out / dropped / added, parked sales, void reasons.

ALTER TABLE pos_sale ADD COLUMN void_reason VARCHAR(160) NULL;

-- Every movement of cash in a drawer that is not a sale: signed, so the drawer's expected cash is a plain sum.
CREATE TABLE pos_cash_movement (
    id            BIGINT AUTO_INCREMENT PRIMARY KEY,
    tenant_id     BIGINT        NOT NULL,
    shift_id      BIGINT        NOT NULL,
    currency_code CHAR(3)       NOT NULL,
    kind          VARCHAR(10)   NOT NULL,   -- REFUND, PAID_OUT, DROP, TOP_UP
    amount        DECIMAL(19,4) NOT NULL,   -- negative when cash leaves the drawer
    account_id    BIGINT        NULL,       -- the other side of the entry
    sale_id       BIGINT        NULL,
    reason        VARCHAR(160)  NOT NULL,
    journal_id    BIGINT        NULL,
    created_by    VARCHAR(190)  NOT NULL,
    created_at    DATETIME(6)   NOT NULL,
    KEY ix_pos_cash_shift (shift_id),
    CONSTRAINT fk_pos_cash_shift FOREIGN KEY (shift_id) REFERENCES pos_shift (id)
);

-- A return: a posted credit note against the sale's invoice, paid back in cash or through a payment method.
CREATE TABLE pos_return (
    id             BIGINT AUTO_INCREMENT PRIMARY KEY,
    tenant_id      BIGINT        NOT NULL,
    sale_id        BIGINT        NOT NULL,
    shift_id       BIGINT        NOT NULL,
    credit_note_id BIGINT        NOT NULL,
    currency_code  CHAR(3)       NOT NULL,
    amount         DECIMAL(19,4) NOT NULL,
    method         VARCHAR(60)   NOT NULL,
    reason         VARCHAR(160)  NOT NULL,
    created_by     VARCHAR(190)  NOT NULL,
    created_at     DATETIME(6)   NOT NULL,
    KEY ix_pos_return_sale (sale_id),
    KEY ix_pos_return_shift (shift_id),
    CONSTRAINT fk_pos_return_sale FOREIGN KEY (sale_id) REFERENCES pos_sale (id)
);

-- A sale parked while the customer fetches something: the cart, kept until it is recalled.
CREATE TABLE pos_hold (
    id         BIGINT AUTO_INCREMENT PRIMARY KEY,
    tenant_id  BIGINT       NOT NULL,
    till_id    BIGINT       NOT NULL,
    label      VARCHAR(60)  NOT NULL,
    cart       TEXT         NOT NULL,
    created_by VARCHAR(190) NOT NULL,
    created_at DATETIME(6)  NOT NULL,
    KEY ix_pos_hold_till (till_id),
    CONSTRAINT fk_pos_hold_till FOREIGN KEY (till_id) REFERENCES pos_till (id)
);
