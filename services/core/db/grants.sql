-- Emitted with ddl.sql from the schema in services/core/src/schema/ by ./tools/emit-ddl.
-- Do not edit: gate 15 (./tools/check-ddl) refuses grants that are not the emission. The
-- half of the service boundary that a developer cannot route around.
--
-- Postgres enforces table ownership: one schema per service, two roles per service -- the
-- schema's owner and the role the service runs as --, no cross-schema grant. A lint is worked
-- around with an import; a missing GRANT is not.
--
-- .dependency-cruiser.cjs at the repo root is the lint half. Both, or neither works.

-- Two roles per service. The schema's owner, which nothing logs in as, holds the schema: an owner may drop or
-- create anything in it, whoever owns what is there, so the role the service runs as owns nothing, and a process
-- that is taken over cannot drop the tables it uses. That role holds USAGE on the schema and the four privileges on
-- its tables, and MAINTAIN, with which it vacuums and analyzes what a deletion touched and rebuilds the index of an
-- erased person's words; a table made later reaches it whether the installing role makes it, as this install does, or
-- the schema's owner does.

-- core: owns 67 tables
CREATE ROLE "svc_core_owner" NOINHERIT NOLOGIN;
CREATE ROLE "svc_core" NOINHERIT LOGIN;
ALTER SCHEMA "core" OWNER TO "svc_core_owner";
GRANT USAGE ON SCHEMA "core" TO "svc_core";
GRANT SELECT, INSERT, UPDATE, DELETE, MAINTAIN ON ALL TABLES IN SCHEMA "core" TO "svc_core";
ALTER DEFAULT PRIVILEGES IN SCHEMA "core" GRANT SELECT, INSERT, UPDATE, DELETE, MAINTAIN ON TABLES TO "svc_core";
ALTER DEFAULT PRIVILEGES FOR ROLE "svc_core_owner" IN SCHEMA "core" GRANT SELECT, INSERT, UPDATE, DELETE, MAINTAIN ON TABLES TO "svc_core";
GRANT USAGE ON SCHEMA "extensions" TO "svc_core";
ALTER SEQUENCE "core"."receipt_tickets" OWNER TO "svc_core_owner";
GRANT USAGE ON SEQUENCE "core"."receipt_tickets" TO "svc_core";
ALTER SEQUENCE "core"."vocabulary_generations" OWNER TO "svc_core_owner";
GRANT USAGE ON SEQUENCE "core"."vocabulary_generations" TO "svc_core";

-- No cross-schema grant is issued: a service that needs another service's data calls that service, and a query
-- that has to span two schemas says the two are one deployable, never a GRANT here. USAGE on extensions is none:
-- that schema holds the types, functions and operators of pgvector and pg_textsearch and no service's data, and a role
-- without it cannot name one in a query (ddl.sql says why they have a schema of their own).
REVOKE ALL ON SCHEMA public FROM PUBLIC;

