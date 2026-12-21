export class CreateShaivikPaymentsTables1730004600000 {
  name = "CreateShaivikPaymentsTables1730004600000";

  async up(queryRunner) {
    await queryRunner.query(`
      CREATE EXTENSION IF NOT EXISTS "pgcrypto";

      CREATE TABLE IF NOT EXISTS payment_merchants (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        merchant_code varchar(64) NOT NULL UNIQUE,
        organization_id uuid NULL,
        name varchar(180) NOT NULL,
        logo_url text NULL,
        email varchar(255) NULL,
        phone varchar(40) NULL,
        website_url text NULL,
        status varchar(30) NOT NULL DEFAULT 'ACTIVE',
        metadata jsonb NULL,
        created_at timestamp NOT NULL DEFAULT NOW(),
        updated_at timestamp NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_payment_merchants_org_id
        ON payment_merchants(organization_id);

      CREATE TABLE IF NOT EXISTS payment_applications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        merchant_id uuid NOT NULL REFERENCES payment_merchants(id) ON DELETE CASCADE,
        name varchar(180) NOT NULL,
        environment varchar(16) NOT NULL DEFAULT 'TEST',
        api_key varchar(120) NOT NULL UNIQUE,
        api_secret_hash varchar(128) NOT NULL,
        webhook_secret_encrypted text NULL,
        client_webhook_url text NULL,
        allowed_origins jsonb NOT NULL DEFAULT '[]'::jsonb,
        default_success_url text NULL,
        default_failure_url text NULL,
        enabled_methods jsonb NOT NULL DEFAULT '["UPI","CARD","NETBANKING"]'::jsonb,
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamp NOT NULL DEFAULT NOW(),
        updated_at timestamp NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_payment_applications_merchant_id
        ON payment_applications(merchant_id);

      CREATE TABLE IF NOT EXISTS payment_provider_configs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL REFERENCES payment_applications(id) ON DELETE CASCADE,
        provider varchar(40) NOT NULL,
        environment varchar(16) NOT NULL DEFAULT 'TEST',
        key_id_encrypted text NULL,
        key_secret_encrypted text NULL,
        webhook_secret_encrypted text NULL,
        key_id_masked varchar(60) NULL,
        webhook_connected boolean NOT NULL DEFAULT false,
        enabled_methods jsonb NOT NULL DEFAULT '["UPI","CARD","NETBANKING"]'::jsonb,
        is_active boolean NOT NULL DEFAULT true,
        is_primary boolean NOT NULL DEFAULT true,
        metadata jsonb NULL,
        created_at timestamp NOT NULL DEFAULT NOW(),
        updated_at timestamp NOT NULL DEFAULT NOW(),
        UNIQUE (application_id, provider, environment)
      );

      CREATE TABLE IF NOT EXISTS payments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        payment_id varchar(64) NOT NULL UNIQUE,
        merchant_id uuid NOT NULL REFERENCES payment_merchants(id),
        application_id uuid NOT NULL REFERENCES payment_applications(id),
        environment varchar(16) NOT NULL DEFAULT 'TEST',
        reference_id varchar(160) NULL,
        description text NULL,
        amount numeric(14,2) NOT NULL,
        currency varchar(8) NOT NULL DEFAULT 'INR',
        status varchar(32) NOT NULL DEFAULT 'CREATED',
        provider varchar(40) NOT NULL,
        provider_order_id varchar(160) NULL,
        provider_payment_id varchar(160) NULL,
        payment_method varchar(40) NULL,
        upi_app varchar(32) NULL,
        customer_name varchar(160) NULL,
        customer_email varchar(255) NULL,
        customer_phone varchar(40) NULL,
        success_url text NULL,
        failure_url text NULL,
        failure_reason text NULL,
        refunded_amount numeric(14,2) NOT NULL DEFAULT 0,
        metadata jsonb NULL,
        paid_at timestamp NULL,
        expires_at timestamp NULL,
        created_at timestamp NOT NULL DEFAULT NOW(),
        updated_at timestamp NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_payments_merchant_id ON payments(merchant_id);
      CREATE INDEX IF NOT EXISTS idx_payments_application_id ON payments(application_id);
      CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);
      CREATE INDEX IF NOT EXISTS idx_payments_reference_id ON payments(application_id, reference_id);
      CREATE INDEX IF NOT EXISTS idx_payments_provider_order_id ON payments(provider_order_id);
      CREATE INDEX IF NOT EXISTS idx_payments_created_at ON payments(created_at DESC);

      CREATE TABLE IF NOT EXISTS payment_transactions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        payment_uuid uuid NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
        payment_id varchar(64) NOT NULL,
        merchant_id uuid NOT NULL,
        application_id uuid NOT NULL,
        provider varchar(40) NOT NULL,
        provider_order_id varchar(160) NULL,
        provider_payment_id varchar(160) NULL,
        event_type varchar(64) NOT NULL,
        status varchar(32) NOT NULL,
        method varchar(40) NULL,
        upi_app varchar(32) NULL,
        amount numeric(14,2) NOT NULL,
        currency varchar(8) NOT NULL DEFAULT 'INR',
        failure_reason text NULL,
        raw_payload jsonb NULL,
        created_at timestamp NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_payment_transactions_payment_uuid
        ON payment_transactions(payment_uuid);

      CREATE TABLE IF NOT EXISTS payment_refunds (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        refund_id varchar(64) NOT NULL UNIQUE,
        payment_uuid uuid NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
        payment_id varchar(64) NOT NULL,
        merchant_id uuid NOT NULL,
        application_id uuid NOT NULL,
        provider varchar(40) NOT NULL,
        provider_refund_id varchar(160) NULL,
        amount numeric(14,2) NOT NULL,
        currency varchar(8) NOT NULL DEFAULT 'INR',
        status varchar(32) NOT NULL DEFAULT 'PROCESSING',
        reason text NULL,
        requested_by varchar(160) NULL,
        raw_response jsonb NULL,
        created_at timestamp NOT NULL DEFAULT NOW(),
        updated_at timestamp NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_payment_refunds_payment_uuid
        ON payment_refunds(payment_uuid);

      CREATE TABLE IF NOT EXISTS payment_webhook_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        provider varchar(40) NOT NULL,
        event_id varchar(180) NOT NULL,
        event_type varchar(80) NOT NULL,
        payment_id varchar(64) NULL,
        signature_valid boolean NOT NULL DEFAULT true,
        processed boolean NOT NULL DEFAULT false,
        processing_result varchar(64) NULL,
        payload jsonb NULL,
        error_message text NULL,
        received_at timestamp NOT NULL DEFAULT NOW(),
        processed_at timestamp NULL,
        UNIQUE (provider, event_id)
      );

      CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_payment_id
        ON payment_webhook_events(payment_id);

      CREATE TABLE IF NOT EXISTS payment_client_webhooks (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        payment_uuid uuid NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
        payment_id varchar(64) NOT NULL,
        merchant_id uuid NOT NULL,
        application_id uuid NOT NULL,
        target_url text NOT NULL,
        event_name varchar(80) NOT NULL,
        payload jsonb NOT NULL,
        status varchar(24) NOT NULL DEFAULT 'PENDING',
        attempts integer NOT NULL DEFAULT 0,
        max_attempts integer NOT NULL DEFAULT 5,
        last_response_code integer NULL,
        last_error text NULL,
        next_retry_at timestamp NULL,
        delivered_at timestamp NULL,
        created_at timestamp NOT NULL DEFAULT NOW(),
        updated_at timestamp NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_payment_client_webhooks_status
        ON payment_client_webhooks(status);
      CREATE INDEX IF NOT EXISTS idx_payment_client_webhooks_payment_id
        ON payment_client_webhooks(payment_id);
    `);
  }

  async down(queryRunner) {
    await queryRunner.query(`
      DROP TABLE IF EXISTS payment_client_webhooks;
      DROP TABLE IF EXISTS payment_webhook_events;
      DROP TABLE IF EXISTS payment_refunds;
      DROP TABLE IF EXISTS payment_transactions;
      DROP TABLE IF EXISTS payments;
      DROP TABLE IF EXISTS payment_provider_configs;
      DROP TABLE IF EXISTS payment_applications;
      DROP TABLE IF EXISTS payment_merchants;
    `);
  }
}
