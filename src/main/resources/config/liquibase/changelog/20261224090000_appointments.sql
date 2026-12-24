--liquibase formatted sql

--changeset booking:20261224090000-1
CREATE TABLE booking_person (
    id uuid PRIMARY KEY,
    phone varchar(16) NOT NULL UNIQUE,
    first_name varchar(80) NOT NULL,
    last_name varchar(80) NOT NULL,
    business_name varchar(120),
    administrator boolean NOT NULL DEFAULT false
);
CREATE TABLE booking_calendar (
    id uuid PRIMARY KEY,
    owner_id uuid NOT NULL UNIQUE REFERENCES booking_person(id),
    weekdays varchar(13) NOT NULL,
    opens_at time NOT NULL,
    closes_at time NOT NULL,
    capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 100),
    mode varchar(12) NOT NULL CHECK (mode IN ('INDIVIDUAL','GROUP')),
    CHECK (opens_at < closes_at),
    CHECK (mode <> 'INDIVIDUAL' OR capacity = 1)
);
CREATE TABLE booking_appointment (
    id uuid PRIMARY KEY,
    calendar_id uuid NOT NULL REFERENCES booking_calendar(id),
    client_id uuid NOT NULL REFERENCES booking_person(id),
    starts_at timestamptz NOT NULL,
    status varchar(10) NOT NULL CHECK (status IN ('ACTIVE','CANCELLED')),
    created_at timestamptz NOT NULL DEFAULT now(),
    cancelled_at timestamptz
);
CREATE UNIQUE INDEX booking_one_active_per_client ON booking_appointment(calendar_id, starts_at, client_id) WHERE status = 'ACTIVE';
CREATE INDEX booking_slots ON booking_appointment(calendar_id, starts_at) WHERE status = 'ACTIVE';
CREATE INDEX booking_client ON booking_appointment(client_id, starts_at);
CREATE TABLE booking_outbox (
    id uuid PRIMARY KEY,
    appointment_id uuid NOT NULL UNIQUE REFERENCES booking_appointment(id),
    payload jsonb NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    delivered_at timestamptz,
    last_error varchar(300)
);
CREATE TABLE booking_webhook_receipt (
    id uuid PRIMARY KEY,
    received_at timestamptz NOT NULL DEFAULT now(),
    payload jsonb NOT NULL
);
