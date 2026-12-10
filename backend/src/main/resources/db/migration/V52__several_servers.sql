-- Running the application on several servers against one database.
-- A scheduled job runs on only one of them at a time: whoever takes the lock first, until it runs out.
CREATE TABLE job_lock (
  name VARCHAR(60) NOT NULL PRIMARY KEY, locked_until DATETIME(6) NOT NULL, owner VARCHAR(100) NOT NULL
);
-- A counter every server watches: when it moves, each server forgets what it remembered (roles, menus)
CREATE TABLE cache_epoch (
  id TINYINT NOT NULL PRIMARY KEY, epoch BIGINT NOT NULL
);
INSERT INTO cache_epoch (id, epoch) VALUES (1, 0);
