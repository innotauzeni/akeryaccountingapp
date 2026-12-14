-- Akery Accounting: creates the database and the account the application signs in to MySQL with.
-- Run once, on the database server, as the MySQL administrator:
--     mysql -u root -p < 01-create-database-and-user.sql        (in PowerShell: cmd /c "mysql -u root -p < 01-create-database-and-user.sql")
-- The application creates every table itself the first time it starts (the migrations in the jar), so nothing else is loaded.
-- It therefore needs the right to create and change tables in its own database; it needs nothing on any other database.

CREATE DATABASE IF NOT EXISTS `{{DB_NAME}}` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE USER IF NOT EXISTS '{{DB_USER}}'@'localhost' IDENTIFIED BY '{{DB_PASSWORD}}';
-- running this file again sets the password again, so it always matches C:\akery\config\application.yml
ALTER USER '{{DB_USER}}'@'localhost' IDENTIFIED BY '{{DB_PASSWORD}}';

GRANT ALL PRIVILEGES ON `{{DB_NAME}}`.* TO '{{DB_USER}}'@'localhost';
FLUSH PRIVILEGES;

-- Check: this should list the database and show the grant.
SHOW DATABASES LIKE '{{DB_NAME}}';
SHOW GRANTS FOR '{{DB_USER}}'@'localhost';
