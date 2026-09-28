-- One database per service (service isolation). Postgres runs this file only
-- when the data volume is empty, so it deliberately creates nothing but the
-- databases: tables belong to each service's migrations
-- (services/<name>/src/migrations), which run at every boot and so also reach
-- databases that already hold data.
CREATE DATABASE user_service_db;
CREATE DATABASE order_service_db;
CREATE DATABASE payment_service_db;
