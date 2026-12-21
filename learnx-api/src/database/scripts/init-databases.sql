-- Ensures isolated development (`learnx`) and test (`learnx_test`) databases exist
-- on initial PostgreSQL container volume initialization.
SELECT 'CREATE DATABASE learnx_test'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'learnx_test')\gexec
