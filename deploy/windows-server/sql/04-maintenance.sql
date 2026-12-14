-- Things an administrator sometimes needs. Read each one before running it. Run with:
--     mysql -u {{DB_USER}} -p {{DB_NAME}}

-- 1. The platform owner is locked out after too many wrong passwords. This unlocks the account (it also unlocks itself after 15 minutes).
-- UPDATE app_user SET failed_logins = 0, locked_until = NULL WHERE system_owner = 1;

-- 2. See who signed in last, and from where.
-- SELECT email, last_login_at FROM app_user WHERE last_login_at IS NOT NULL ORDER BY last_login_at DESC LIMIT 20;

-- 3. How big is the database, table by table (the biggest first).
-- SELECT table_name, ROUND((data_length + index_length) / 1048576, 1) AS mb FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY mb DESC LIMIT 20;

-- 4. Backing up and restoring are done from the command line, not here (C:\akery\backups holds the nightly copies):
--      mysqldump -u {{DB_USER}} -p --single-transaction --routines {{DB_NAME}} > akery-backup.sql
--      mysql -u {{DB_USER}} -p {{DB_NAME}} < akery-backup.sql        (restore into an empty database, with the application stopped)
