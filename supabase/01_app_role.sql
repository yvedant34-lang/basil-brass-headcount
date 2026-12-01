-- The app logs in as basil_app, which can read and write the basil tables and nothing else.
-- The password is never in this file: run scripts/db-credential.ts to make one and print its SCRAM verifier.
create role basil_app login noinherit nocreatedb nocreaterole password '<SCRAM verifier>';
grant usage on schema basil to basil_app;
grant select, insert, update, delete on all tables in schema basil to basil_app;
alter default privileges in schema basil grant select, insert, update, delete on tables to basil_app;
revoke all on schema basil from anon, authenticated;
