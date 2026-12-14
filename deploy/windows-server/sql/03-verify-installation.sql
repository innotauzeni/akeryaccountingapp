-- Run after the first start, to see that the application built the database and made the owner login:
--     mysql -u {{DB_USER}} -p {{DB_NAME}} < 03-verify-installation.sql

-- The last migration that was applied, and whether any failed (success must be 1 for every row).
SELECT version, description, success, installed_on FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 5;
SELECT COUNT(*) AS migrations_applied, SUM(success = 0) AS migrations_failed FROM flyway_schema_history;

-- The platform owner login exists, is active, and is not locked.
SELECT email, username, active, failed_logins, locked_until FROM app_user WHERE system_owner = 1;

-- Built-in screens and permissions loaded with the migrations (these counts only grow with new versions).
SELECT (SELECT COUNT(*) FROM permission) AS permissions, (SELECT COUNT(*) FROM sub_module) AS screens;

-- Nothing yet belongs to a customer until you sign them up.
SELECT COUNT(*) AS organisations FROM tenant WHERE platform = 0;
