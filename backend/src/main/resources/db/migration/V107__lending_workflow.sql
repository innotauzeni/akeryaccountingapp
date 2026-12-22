-- The loan's road: assessed on the ground by the loan officer, pushed to credit, reviewed, approved, offer letter, signed, paid out.
ALTER TABLE loan_application
    ADD COLUMN submitted_on DATE NULL, ADD COLUMN submitted_by VARCHAR(190) NULL, ADD COLUMN credit_status VARCHAR(12) NULL, ADD COLUMN credit_by VARCHAR(190) NULL, ADD COLUMN credit_on DATE NULL,
    ADD COLUMN credit_note VARCHAR(1000) NULL, ADD COLUMN still_interested BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE loan_product ADD COLUMN require_credit_review BOOLEAN NOT NULL DEFAULT FALSE, ADD COLUMN reminder_days INT NOT NULL DEFAULT 3;

-- lists each lender keeps for itself: kinds of field photo, documents the credit officer looks for, kinds of activity
CREATE TABLE loan_list_item (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, kind VARCHAR(10) NOT NULL, name VARCHAR(100) NOT NULL,
    sort_order INT NOT NULL DEFAULT 100, active BOOLEAN NOT NULL DEFAULT TRUE, UNIQUE KEY uq_loan_list_item (company_id, kind, name)
);

CREATE TABLE loan_field_photo (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, application_id BIGINT NOT NULL, category VARCHAR(100) NOT NULL, caption VARCHAR(200) NULL, file_id BIGINT NOT NULL,
    taken_by VARCHAR(190) NULL, taken_at DATETIME(6) NOT NULL, KEY ix_loan_photo (application_id)
);
CREATE TABLE loan_credit_doc (
    application_id BIGINT NOT NULL, item_id BIGINT NOT NULL, tenant_id BIGINT NOT NULL, received BOOLEAN NOT NULL DEFAULT FALSE, note VARCHAR(300) NULL, PRIMARY KEY (application_id, item_id)
);

-- what each loan officer does with his clients, and what he has still to do
CREATE TABLE loan_activity (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, application_id BIGINT NULL, client_id BIGINT NULL, officer_id BIGINT NULL, officer_name VARCHAR(150) NULL,
    kind VARCHAR(100) NOT NULL, occurred_at DATETIME NOT NULL, outcome VARCHAR(1000) NULL, promise_date DATE NULL, promise_amount DECIMAL(19,4) NULL, follow_up_on DATE NULL,
    created_at DATETIME(6) NOT NULL, KEY ix_loan_activity_officer (company_id, officer_id, occurred_at), KEY ix_loan_activity_app (application_id)
);
CREATE TABLE loan_task (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, officer_id BIGINT NULL, application_id BIGINT NULL, client_id BIGINT NULL, title VARCHAR(250) NOT NULL,
    due_on DATE NOT NULL, status VARCHAR(6) NOT NULL DEFAULT 'OPEN', done_on DATE NULL, done_note VARCHAR(500) NULL, created_by VARCHAR(190) NULL, auto_key VARCHAR(60) NULL, created_at DATETIME(6) NOT NULL,
    UNIQUE KEY uq_loan_task_auto (company_id, auto_key), KEY ix_loan_task_officer (company_id, officer_id, status, due_on)
);
-- a reminder sent to a client about one instalment is sent once
CREATE TABLE loan_reminder (
    schedule_id BIGINT NOT NULL, kind VARCHAR(12) NOT NULL, sent_on DATE NOT NULL, PRIMARY KEY (schedule_id, kind)
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'LON.PIPELINE' code, 'Loan Pipeline' name, '/lending/pipeline' route, 3 ord UNION ALL SELECT 'LON.CREDIT','Credit Review','/lending/pipeline',5 UNION ALL SELECT 'LON.ACTIVITY','My Work and Activities','/lending/my-work',4
      UNION ALL SELECT 'LON.PHOTOCAT','Field Photo Types','/m/loan-photo-types',18 UNION ALL SELECT 'LON.DOCREQ','Documents Credit Checks','/m/loan-document-checks',19
      UNION ALL SELECT 'LON.ACTTYPE','Activity Types','/m/loan-activity-types',20) x
WHERE m.code = 'LON';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('LON.PIPELINE','VIEW'),('LON.CREDIT','VIEW,EDIT'),('LON.ACTIVITY','VIEW,CREATE,EDIT'),('LON.PHOTOCAT','VIEW,CREATE,EDIT'),('LON.DOCREQ','VIEW,CREATE,EDIT'),('LON.ACTTYPE','VIEW,CREATE,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id FROM role_permission rp JOIN permission o ON o.id = rp.permission_id WHERE o.name = 'SEC.ROLE.CREATE' AND NOT rp.is_deleted) r
JOIN permission n ON n.name IN ('LON.PIPELINE.VIEW','LON.CREDIT.VIEW','LON.CREDIT.EDIT','LON.ACTIVITY.VIEW','LON.ACTIVITY.CREATE','LON.ACTIVITY.EDIT','LON.PHOTOCAT.VIEW','LON.PHOTOCAT.CREATE','LON.PHOTOCAT.EDIT','LON.DOCREQ.VIEW','LON.DOCREQ.CREATE','LON.DOCREQ.EDIT',
                                'LON.ACTTYPE.VIEW','LON.ACTTYPE.CREATE','LON.ACTTYPE.EDIT');
