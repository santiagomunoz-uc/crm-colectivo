-- Permisos explícitos para la API (service_role). Ejecutar después de 0001_schema.sql.
-- Algunos proyectos nuevos de Supabase no dan permisos automáticos sobre tablas creadas por SQL.
-- anon y authenticated NO reciben nada: la web nunca lee tablas directamente.
-- Columna añadida tras la revisión (por si 0001 se ejecutó antes de agregarla)
alter table members add column if not exists email text unique;

grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
