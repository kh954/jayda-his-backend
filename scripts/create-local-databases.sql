CREATE ROLE svc_platform LOGIN PASSWORD 'local-dev-password' CREATEDB;
CREATE DATABASE jayda_platform        OWNER svc_platform;
CREATE DATABASE jayda_platform_shadow OWNER svc_platform;

CREATE ROLE svc_access LOGIN PASSWORD 'local-dev-password' CREATEDB;
CREATE DATABASE jayda_access        OWNER svc_access;
CREATE DATABASE jayda_access_shadow OWNER svc_access;

CREATE ROLE svc_outpatient LOGIN PASSWORD 'local-dev-password' CREATEDB;
CREATE DATABASE jayda_outpatient        OWNER svc_outpatient;
CREATE DATABASE jayda_outpatient_shadow OWNER svc_outpatient;

CREATE ROLE svc_clinical LOGIN PASSWORD 'local-dev-password' CREATEDB;
CREATE DATABASE jayda_clinical        OWNER svc_clinical;
CREATE DATABASE jayda_clinical_shadow OWNER svc_clinical;

CREATE ROLE svc_fertility LOGIN PASSWORD 'local-dev-password' CREATEDB;
CREATE DATABASE jayda_fertility        OWNER svc_fertility;
CREATE DATABASE jayda_fertility_shadow OWNER svc_fertility;

CREATE ROLE svc_inventory LOGIN PASSWORD 'local-dev-password' CREATEDB;
CREATE DATABASE jayda_inventory        OWNER svc_inventory;
CREATE DATABASE jayda_inventory_shadow OWNER svc_inventory;

CREATE ROLE svc_billing LOGIN PASSWORD 'local-dev-password' CREATEDB;
CREATE DATABASE jayda_billing        OWNER svc_billing;
CREATE DATABASE jayda_billing_shadow OWNER svc_billing;

CREATE ROLE svc_analytics LOGIN PASSWORD 'local-dev-password' CREATEDB;
CREATE DATABASE jayda_analytics        OWNER svc_analytics;
CREATE DATABASE jayda_analytics_shadow OWNER svc_analytics;