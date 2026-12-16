\getenv app_password APP_DB_PASSWORD
\getenv observability_password OBSERVABILITY_DB_PASSWORD

CREATE ROLE feynman_app LOGIN PASSWORD :'app_password';
CREATE ROLE feynman_observability LOGIN PASSWORD :'observability_password';

CREATE DATABASE feynman_app OWNER feynman_app;
CREATE DATABASE feynman_observability OWNER feynman_observability;

REVOKE ALL ON DATABASE feynman_app FROM PUBLIC;
REVOKE ALL ON DATABASE feynman_observability FROM PUBLIC;
