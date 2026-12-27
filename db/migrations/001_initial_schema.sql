CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE venues (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text NOT NULL UNIQUE,
    name text NOT NULL,
    address text NOT NULL,
    city text NOT NULL,
    timezone text NOT NULL,
    image_urls text[] NOT NULL DEFAULT '{}',
    amenities text[] NOT NULL DEFAULT '{}'
);

CREATE TABLE courts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id uuid NOT NULL REFERENCES venues (id),
    name text NOT NULL,
    sport text NOT NULL,
    hourly_price_minor integer NOT NULL CHECK (hourly_price_minor >= 0),
    UNIQUE (venue_id, name)
);

CREATE TABLE operating_hours (
    court_id uuid NOT NULL REFERENCES courts (id),
    weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
    opening_time time NOT NULL,
    closing_time time NOT NULL,
    PRIMARY KEY (court_id, weekday, opening_time),
    CHECK (opening_time < closing_time)
);

CREATE TABLE bookings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id),
    court_id uuid NOT NULL REFERENCES courts (id),
    start_at timestamptz NOT NULL,
    end_at timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
    amount_minor integer NOT NULL CHECK (amount_minor >= 0),
    currency text NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT bookings_valid_interval CHECK (
        isfinite(start_at) AND isfinite(end_at) AND start_at < end_at
    ),
    CONSTRAINT bookings_no_overlapping_confirmed_slots EXCLUDE USING gist (
        court_id WITH =,
        tstzrange(start_at, end_at, '[)') WITH &&
    ) WHERE (status = 'confirmed')
);

CREATE INDEX bookings_user_start_idx ON bookings (user_id, start_at DESC);

CREATE TABLE booking_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    booking_id uuid NOT NULL REFERENCES bookings (id),
    action text NOT NULL CHECK (action IN ('confirmed', 'rescheduled', 'cancelled')),
    previous_state jsonb,
    new_state jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX booking_history_booking_idx ON booking_history (booking_id, id);

CREATE TABLE idempotency_keys (
    user_id uuid NOT NULL REFERENCES users (id),
    key text NOT NULL CHECK (length(key) BETWEEN 1 AND 255),
    operation text NOT NULL,
    request_fingerprint text NOT NULL,
    response_status smallint CHECK (response_status BETWEEN 200 AND 599),
    response_body jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, key),
    CHECK ((response_status IS NULL) = (response_body IS NULL))
);
