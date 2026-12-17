-- Insurance brokerage, complete: quotations, agents, levies, endorsements, cancellations with refunds, lapses,
-- documents, claims with their money, and the history of each policy.

CREATE TABLE ins_setting (company_id BIGINT PRIMARY KEY, tenant_id BIGINT NOT NULL, stamp_duty_pct DECIMAL(9,4) NOT NULL DEFAULT 0,
    levy_pct DECIMAL(9,4) NOT NULL DEFAULT 0, lapse_days INT NOT NULL DEFAULT 30, note VARCHAR(2000) NULL);

CREATE TABLE ins_agent (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(150) NOT NULL, phone VARCHAR(40) NULL,
    share_pct DECIMAL(9,4) NOT NULL DEFAULT 0, active BOOLEAN NOT NULL DEFAULT TRUE, UNIQUE KEY uq_ins_agent (company_id, name)
);

ALTER TABLE ins_policy ADD COLUMN agent_id BIGINT NULL, ADD COLUMN details VARCHAR(1000) NULL, ADD COLUMN excess VARCHAR(200) NULL,
    ADD COLUMN quote_group VARCHAR(20) NULL, ADD COLUMN quote_until DATE NULL, ADD COLUMN cancelled_on DATE NULL, ADD COLUMN cancel_reason VARCHAR(300) NULL;

-- several entries can fall on one day now (an endorsement as well as a premium)
ALTER TABLE ins_premium ADD KEY ix_ins_premium_policy (policy_id);
ALTER TABLE ins_premium DROP INDEX uq_ins_premium,
    ADD COLUMN kind VARCHAR(12) NOT NULL DEFAULT 'PREMIUM', ADD COLUMN is_credit BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN levies DECIMAL(19,4) NOT NULL DEFAULT 0, ADD COLUMN agent_share DECIMAL(19,4) NOT NULL DEFAULT 0, ADD COLUMN agent_payment_id BIGINT NULL;

CREATE TABLE ins_agent_payment (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, agent_id BIGINT NOT NULL, paid_on DATE NOT NULL,
    amount DECIMAL(19,4) NOT NULL, journal_id BIGINT NOT NULL
);
CREATE TABLE ins_event (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, policy_id BIGINT NOT NULL, claim_id BIGINT NULL, kind VARCHAR(12) NOT NULL, detail VARCHAR(500) NULL,
    actor VARCHAR(190) NOT NULL, at DATETIME(6) NOT NULL, KEY ix_ins_event (policy_id)
);
CREATE TABLE ins_file (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, policy_id BIGINT NOT NULL, claim_id BIGINT NULL,
    file_id BIGINT NOT NULL, file_name VARCHAR(255) NOT NULL, note VARCHAR(200) NULL, uploaded_by VARCHAR(190) NOT NULL, uploaded_at DATETIME(6) NOT NULL,
    KEY ix_ins_file (policy_id)
);
ALTER TABLE ins_claim ADD COLUMN insurer_ref VARCHAR(60) NULL, ADD COLUMN approved DECIMAL(19,4) NULL,
    ADD COLUMN received DECIMAL(19,4) NOT NULL DEFAULT 0, ADD COLUMN paid_out DECIMAL(19,4) NOT NULL DEFAULT 0;

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('2287','Claim money held for clients','LIABILITY','2000',1,NULL), ('6445','Commission paid to agents','EXPENSE','6000',1,NULL);
INSERT INTO posting_key (code, name, default_account_code, sort_order) VALUES
('INS_CLAIMS_HELD','Claim money held for clients','2287',61), ('INS_AGENT_COMMISSION','Commission paid to agents','6445',62);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT s.module_id, 'INS.AGENT', 'Agents', '/m/insurance-agents', 3, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'INS.INSURER';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('INS.AGENT','VIEW,CREATE,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id WHERE o.name = 'INS.INSURER.CREATE' AND NOT rp.is_deleted) r
JOIN permission n ON n.name LIKE 'INS.AGENT.%';
-- claims are now worked on their own page
UPDATE sub_module SET route = '/insurance/claims' WHERE code = 'INS.CLAIM';
