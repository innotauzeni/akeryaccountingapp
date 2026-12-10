-- Every company gets its numbering for every kind of document now, instead of the first request creating it
-- (two requests at once could collide). New companies are seeded when they are made.
INSERT IGNORE INTO number_sequence (tenant_id, company_id, document_type, pattern, reset_period, uuid, created_at)
SELECT c.tenant_id, c.id, d.code, d.default_pattern, d.default_reset, UUID(), NOW(6) FROM company c CROSS JOIN document_type d;
