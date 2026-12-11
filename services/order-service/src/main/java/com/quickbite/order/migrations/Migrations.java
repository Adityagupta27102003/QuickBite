package com.quickbite.order.migrations;

import com.quickbite.shared.db.Migration;
import java.util.List;

/**
 * Applied in this order at boot. Append new migrations - never edit or reorder
 * one that has shipped. The ids match the ones the Node service recorded.
 */
public final class Migrations {
  private Migrations() {}

  /**
   * The schema as it stood when migrations were introduced. Every statement is
   * IF NOT EXISTS because databases created earlier by init.sql already have all
   * of it - for them this only records the baseline. driver_id is added
   * separately because the oldest databases predate it and got it by hand.
   */
  static final Migration INITIAL_SCHEMA = new Migration("001_initial_schema", """
      CREATE TABLE IF NOT EXISTS orders (
        id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id          UUID NOT NULL,
        restaurant_id    VARCHAR(100) NOT NULL,   -- Mongo ObjectId as string
        status           VARCHAR(30) NOT NULL DEFAULT 'pending',
        total_amount     DECIMAL(10, 2) NOT NULL,
        delivery_fee     DECIMAL(10, 2) DEFAULT 0,
        delivery_address JSONB NOT NULL,
        payment_status   VARCHAR(20) DEFAULT 'pending',
        payment_method   VARCHAR(20) DEFAULT 'cod',
        notes            TEXT,
        created_at       TIMESTAMPTZ DEFAULT NOW(),
        updated_at       TIMESTAMPTZ DEFAULT NOW()
      );

      -- Set when a driver picks up the order.
      ALTER TABLE orders ADD COLUMN IF NOT EXISTS driver_id UUID;

      CREATE TABLE IF NOT EXISTS order_items (
        id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id       UUID REFERENCES orders(id) ON DELETE CASCADE,
        menu_item_id   VARCHAR(100) NOT NULL,   -- Mongo ObjectId as string
        name           VARCHAR(150) NOT NULL,
        price          DECIMAL(10, 2) NOT NULL,
        quantity       INT NOT NULL,
        customizations JSONB
      );

      -- One review per delivered order; restaurant-service folds these into its
      -- running average via the review.submitted Kafka event.
      CREATE TABLE IF NOT EXISTS reviews (
        id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id      UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
        user_id       UUID NOT NULL,
        restaurant_id VARCHAR(100) NOT NULL,
        rating        SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
        comment       TEXT,
        created_at    TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders (user_id);
      CREATE INDEX IF NOT EXISTS idx_orders_status ON orders (status);
      CREATE INDEX IF NOT EXISTS idx_orders_restaurant_id ON orders (restaurant_id);
      CREATE INDEX IF NOT EXISTS idx_orders_driver_id ON orders (driver_id);
      CREATE INDEX IF NOT EXISTS idx_reviews_restaurant_id ON reviews (restaurant_id);
      CREATE INDEX IF NOT EXISTS idx_reviews_user_id ON reviews (user_id);
      """);

  public static final List<Migration> ALL = List.of(INITIAL_SCHEMA);
}
