-- Once, as the administrator of an own PostgreSQL server, with two passwords of your own. Use letters
-- and digits for Keycloak's: it would rewrite some other characters.
--   psql -U postgres -v app_password=... -v keycloak_password=... < databases.sql
CREATE ROLE sunquizzed LOGIN PASSWORD :'app_password';
CREATE DATABASE sunquizzed OWNER sunquizzed;
CREATE ROLE keycloak LOGIN PASSWORD :'keycloak_password';
CREATE DATABASE keycloak OWNER keycloak;
