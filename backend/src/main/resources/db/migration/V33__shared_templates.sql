-- A shared default also prints in companies that have no design of their own: every company of the organisation, or,
-- for the platform's own designs, every organisation.
ALTER TABLE document_template ADD shared BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE document_template t JOIN tenant o ON o.id = t.tenant_id SET t.shared = TRUE WHERE t.is_default AND o.platform;
