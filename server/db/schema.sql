-- Prices are whole rupees. Dates are saved in UTC. Snapshots keep an address or
-- service as it was when booked, even if it changes later.

CREATE TABLE users (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name     VARCHAR(100) NOT NULL,
  email         VARCHAR(254) NOT NULL,
  password_hash CHAR(60)     NOT NULL,
  phone         VARCHAR(20)  NOT NULL DEFAULT '',
  created_at    DATETIME     NOT NULL,
  UNIQUE KEY uq_users_email (email)
);

CREATE TABLE addresses (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED NOT NULL,
  label       VARCHAR(50)  NOT NULL,
  line1       VARCHAR(255) NOT NULL,
  line2       VARCHAR(255) NOT NULL DEFAULT '',
  city        VARCHAR(100) NOT NULL,
  state       VARCHAR(100) NOT NULL,
  postal_code CHAR(6)      NOT NULL,
  country     VARCHAR(50)  NOT NULL DEFAULT 'India',
  is_default  BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at  DATETIME     NOT NULL,
  -- the user's id on their default address and NULL on the others. A unique key
  -- allows many NULLs, so each user can have only one default.
  default_for_user INT UNSIGNED AS (IF(is_default, user_id, NULL)) VIRTUAL,
  UNIQUE KEY uq_addresses_one_default (default_for_user),
  KEY idx_addresses_user (user_id),
  CONSTRAINT fk_addresses_user FOREIGN KEY (user_id) REFERENCES users (id)
);

CREATE TABLE bookings (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id          INT UNSIGNED NOT NULL,
  -- sent by the browser, so a repeated request can't book twice
  request_id       CHAR(36)     NOT NULL,
  request_hash     CHAR(64)     NOT NULL,
  status           ENUM('pending', 'confirmed', 'completed', 'cancelled') NOT NULL,
  scheduled_at     DATETIME     NOT NULL,
  address_snapshot JSON         NOT NULL,
  subtotal         INT UNSIGNED NOT NULL,
  tax_amount       INT UNSIGNED NOT NULL,
  platform_fee     INT UNSIGNED NOT NULL,
  total_amount     INT UNSIGNED NOT NULL,
  notes            VARCHAR(1000) NOT NULL DEFAULT '',
  created_at       DATETIME     NOT NULL,
  -- also used to list a user's bookings, as it starts with user_id
  UNIQUE KEY uq_bookings_request (user_id, request_id),
  CONSTRAINT fk_bookings_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT ck_bookings_total CHECK (total_amount = subtotal + tax_amount + platform_fee)
);

CREATE TABLE booking_items (
  booking_id       INT UNSIGNED     NOT NULL,
  line_no          TINYINT UNSIGNED NOT NULL,
  service_id       VARCHAR(40)      NOT NULL,
  bhk              VARCHAR(10)      NULL,
  quantity         INT UNSIGNED     NOT NULL,
  price            INT UNSIGNED     NOT NULL,
  service_snapshot JSON             NOT NULL,
  PRIMARY KEY (booking_id, line_no),
  CONSTRAINT fk_items_booking FOREIGN KEY (booking_id) REFERENCES bookings (id),
  CONSTRAINT ck_items_quantity CHECK (quantity >= 1)
);

CREATE TABLE payments (
  id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  booking_id          INT UNSIGNED NOT NULL,
  provider            ENUM('simulated_card', 'pay_after_service') NULL,
  provider_order_id   VARCHAR(60)  NULL,
  provider_payment_id VARCHAR(60)  NULL,
  amount              INT UNSIGNED NOT NULL,
  status              ENUM('pending', 'succeeded', 'refunded', 'cancelled') NOT NULL,
  created_at          DATETIME     NOT NULL,
  paid_at             DATETIME     NULL,
  UNIQUE KEY uq_payments_booking (booking_id),
  UNIQUE KEY uq_payments_provider_payment (provider_payment_id),
  CONSTRAINT fk_payments_booking FOREIGN KEY (booking_id) REFERENCES bookings (id),
  -- paid_at is set exactly when money was received
  CONSTRAINT ck_payments_paid CHECK ((status IN ('succeeded', 'refunded')) = (paid_at IS NOT NULL))
);
