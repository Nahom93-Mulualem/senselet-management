-- Initialize PostgreSQL 18 database and required extensions for CDADMS
-- Run as PostgreSQL superuser: psql -U postgres -f scripts/init_db.sql

SELECT 'CREATE DATABASE cdadms'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'cdadms')\gexec

\c cdadms

CREATE EXTENSION IF NOT EXISTS pg_trgm;
