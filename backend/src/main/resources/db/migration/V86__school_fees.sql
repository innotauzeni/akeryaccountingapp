-- School fees: students and their classes, the fee structure, discounts and bursaries, billing a term to the parents as ordinary sales invoices (one invoice for all the
-- children of a family), arrears and reminders to parents by SMS.
CREATE TABLE school_term (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(80) NOT NULL, term_year INT NOT NULL, start_date DATE NOT NULL, end_date DATE NOT NULL,
  due_date DATE NOT NULL, status VARCHAR(8) NOT NULL DEFAULT 'OPEN', created_at DATETIME(6) NOT NULL, UNIQUE KEY uq_term (company_id, name), KEY ix_term_company (company_id, start_date)
);
CREATE TABLE school_class (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(80) NOT NULL, grade VARCHAR(40) NOT NULL, teacher VARCHAR(120) NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE, created_at DATETIME(6) NOT NULL, UNIQUE KEY uq_class (company_id, name)
);
CREATE TABLE school_student (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL, admission_number VARCHAR(40) NOT NULL, first_name VARCHAR(80) NOT NULL,
  last_name VARCHAR(80) NOT NULL, gender CHAR(1) NULL, date_of_birth DATE NULL, class_id BIGINT NULL, guardian_party_id BIGINT NOT NULL, boarding VARCHAR(40) NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'ACTIVE', admitted_on DATE NOT NULL, left_on DATE NULL, exit_reason VARCHAR(40) NULL, notes VARCHAR(300) NULL, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_student_no (company_id, admission_number), KEY ix_student_class (class_id, status), KEY ix_student_guardian (guardian_party_id), FOREIGN KEY (class_id) REFERENCES school_class(id)
);
CREATE TABLE school_fee (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(100) NOT NULL, fee_type VARCHAR(40) NOT NULL, grade VARCHAR(40) NULL, boarding VARCHAR(40) NULL,
  term_id BIGINT NULL, amount DECIMAL(16,2) NOT NULL, currency_code CHAR(3) NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE, created_at DATETIME(6) NOT NULL,
  KEY ix_fee_company (company_id, active), FOREIGN KEY (term_id) REFERENCES school_term(id)
);
CREATE TABLE school_concession (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, student_id BIGINT NOT NULL, kind VARCHAR(40) NOT NULL, percent DECIMAL(5,2) NOT NULL, term_id BIGINT NULL,
  note VARCHAR(200) NULL, active BOOLEAN NOT NULL DEFAULT TRUE, created_at DATETIME(6) NOT NULL, KEY ix_conc_student (student_id, active), FOREIGN KEY (student_id) REFERENCES school_student(id),
  FOREIGN KEY (term_id) REFERENCES school_term(id)
);
-- what was billed for each student in each term, and on which invoice: a student is billed once for a term
CREATE TABLE school_charge (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, student_id BIGINT NOT NULL, term_id BIGINT NOT NULL, document_id BIGINT NOT NULL, gross DECIMAL(16,2) NOT NULL,
  discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0, amount DECIMAL(16,2) NOT NULL, currency_code CHAR(3) NOT NULL, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_charge (student_id, term_id, currency_code), KEY ix_charge_doc (document_id), FOREIGN KEY (student_id) REFERENCES school_student(id), FOREIGN KEY (term_id) REFERENCES school_term(id)
);

INSERT INTO document_type (code, name, default_pattern, default_reset, approve_permission, route) VALUES ('STUDENT','Student admission','STU/{YYYY}/{SEQ:5}','YEAR',NULL,NULL);

INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('4130','School fees income','INCOME','4000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '4200') x));
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t JOIN account s ON s.code = '4200' AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code = '4130' AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES ('SCHOOL_FEES','School fees income','4130',49);

INSERT INTO system_module (section_id, code, name, icon, sort_order, uuid, created_at)
SELECT id, 'SCH', 'School Fees', 'book', 9, UUID(), NOW(6) FROM section_module WHERE code = 'FINANCE';
INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'SCH.OVERVIEW' code,'School Overview' name,'/school' route,1 ord
      UNION ALL SELECT 'SCH.STUDENT','Students','/m/school-students',2
      UNION ALL SELECT 'SCH.CLASS','Classes','/m/school-classes',3
      UNION ALL SELECT 'SCH.TERM','Terms','/m/school-terms',4
      UNION ALL SELECT 'SCH.FEE','Fee Structure','/m/school-fees',5
      UNION ALL SELECT 'SCH.CONCESSION','Discounts & Bursaries','/m/school-concessions',6
      UNION ALL SELECT 'SCH.BILLING','Bill a Term','/school/billing',7
      UNION ALL SELECT 'SCH.REPORT','School Reports','/school/reports',8
      UNION ALL SELECT 'SCH.LIST','School Lists','/m/school-lists',9) x ON m.code = 'SCH';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('SCH.OVERVIEW','VIEW,EDIT'),('SCH.STUDENT','VIEW,CREATE,EDIT'),('SCH.CLASS','VIEW,CREATE,EDIT'),('SCH.TERM','VIEW,CREATE,EDIT'),('SCH.FEE','VIEW,CREATE,EDIT'),
  ('SCH.CONCESSION','VIEW,CREATE,EDIT'),('SCH.BILLING','VIEW,CREATE'),('SCH.REPORT','VIEW,CREATE'),('SCH.LIST','VIEW,CREATE,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- whoever raises sales invoices today may work with school fees, with the same kind of right
CREATE TEMPORARY TABLE grant_map (src VARCHAR(60), dst VARCHAR(60));
INSERT INTO grant_map VALUES
 ('AR.INVOICE.VIEW','SCH.OVERVIEW.VIEW'),('AR.INVOICE.POST','SCH.OVERVIEW.EDIT'),
 ('AR.INVOICE.VIEW','SCH.STUDENT.VIEW'),('AR.INVOICE.CREATE','SCH.STUDENT.CREATE'),('AR.INVOICE.EDIT','SCH.STUDENT.EDIT'),
 ('AR.INVOICE.VIEW','SCH.CLASS.VIEW'),('AR.INVOICE.CREATE','SCH.CLASS.CREATE'),('AR.INVOICE.EDIT','SCH.CLASS.EDIT'),
 ('AR.INVOICE.VIEW','SCH.TERM.VIEW'),('AR.INVOICE.CREATE','SCH.TERM.CREATE'),('AR.INVOICE.EDIT','SCH.TERM.EDIT'),
 ('AR.INVOICE.VIEW','SCH.FEE.VIEW'),('AR.INVOICE.CREATE','SCH.FEE.CREATE'),('AR.INVOICE.EDIT','SCH.FEE.EDIT'),
 ('AR.INVOICE.VIEW','SCH.CONCESSION.VIEW'),('AR.INVOICE.CREATE','SCH.CONCESSION.CREATE'),('AR.INVOICE.EDIT','SCH.CONCESSION.EDIT'),
 ('AR.INVOICE.VIEW','SCH.BILLING.VIEW'),('AR.INVOICE.CREATE','SCH.BILLING.CREATE'),
 ('AR.INVOICE.VIEW','SCH.REPORT.VIEW'),('AR.INVOICE.CREATE','SCH.REPORT.CREATE'),
 ('AR.INVOICE.VIEW','SCH.LIST.VIEW'),('AR.INVOICE.CREATE','SCH.LIST.CREATE'),('AR.INVOICE.EDIT','SCH.LIST.EDIT');
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id, o.name src FROM role_permission rp JOIN permission o ON o.id = rp.permission_id AND o.name LIKE 'AR.INVOICE.%' WHERE NOT rp.is_deleted) r
JOIN grant_map g ON g.src = r.src JOIN permission n ON n.name = g.dst;
DROP TEMPORARY TABLE grant_map;
