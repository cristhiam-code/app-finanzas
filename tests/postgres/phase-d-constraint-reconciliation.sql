\set ON_ERROR_STOP on

-- Run only in a fresh, disposable PostgreSQL 17 database.
-- Use -v prod_baseline=false for TEST or -v prod_baseline=true for PROD shape.
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'CREATE ROLE anon NOLOGIN';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'CREATE ROLE authenticated NOLOGIN';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'CREATE ROLE service_role NOLOGIN';
  END IF;
END;
$roles$;

CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $uid$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$uid$;

CREATE TABLE public.app_data (
  owner_id uuid NOT NULL,
  collection text NOT NULL,
  id text NOT NULL,
  data jsonb NOT NULL,
  PRIMARY KEY (owner_id, collection, id)
);

\ir ../../supabase/migrations/20261115000100_app_data_owner_composite_pk.sql
\ir ../../supabase/migrations/20261115221325_lock_app_data_table_privileges.sql
\ir ../../supabase/migrations/20261115230000_restore_app_data_atomically.sql
\ir ../../supabase/migrations/20261122203104_serialize_app_data_writes_and_restore.sql
\ir ../../supabase/migrations/20261124160000_credit_module.sql
\ir ../../supabase/migrations/20261125120000_credit_payment_reversal.sql
\ir ../../supabase/migrations/20261125130000_credit_contract_delete.sql
\ir ../../supabase/migrations/20261128124822_credit_agreement_simulations.sql
\ir ../../supabase/migrations/20261129014759_phase_a_restore_snapshot_reconciliation.sql
\ir ../../supabase/migrations/20261129024750_phase_a_credit_payment_restore_guards.sql
\ir ../../supabase/migrations/20261129014802_phase_a_integrity_trigger_reconciliation.sql
\ir ../../supabase/migrations/20261129131717_credit_draft_edit.sql
\ir ../../supabase/migrations/20261129160000_credit_edit_audit_backup_restore.sql

\if :prod_baseline
  ALTER TABLE public.credit_contract_deletions
    DROP CONSTRAINT credit_contract_deletions_owner_id_credit_id_key;
  ALTER TABLE public.credit_payment_reversals
    DROP CONSTRAINT credit_payment_reversals_transaction_id_owner_id_key;
  ALTER TABLE public.app_data
    ADD CONSTRAINT app_data_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  ALTER TABLE public.credit_payment_reversals
    ADD CONSTRAINT credit_payment_reversals_amount_check CHECK (amount > 0),
    ADD CONSTRAINT credit_payment_reversals_fees_amount_check CHECK (fees_amount >= 0),
    ADD CONSTRAINT credit_payment_reversals_interest_amount_check CHECK (interest_amount >= 0),
    ADD CONSTRAINT credit_payment_reversals_principal_amount_check CHECK (principal_amount >= 0);
\endif

CREATE TEMP TABLE phase_d_preexisting_constraints AS
SELECT conname, oid, pg_catalog.pg_get_constraintdef(oid, true) AS definition
FROM pg_catalog.pg_constraint
WHERE conrelid IN (
  'public.app_data'::regclass,
  'public.credit_payment_reversals'::regclass,
  'public.credit_contract_deletions'::regclass
)
AND conname IN (
  'app_data_owner_id_fkey',
  'credit_payment_reversals_amount_check',
  'credit_payment_reversals_fees_amount_check',
  'credit_payment_reversals_interest_amount_check',
  'credit_payment_reversals_principal_amount_check',
  'credit_contract_deletions_owner_id_credit_id_key',
  'credit_payment_reversals_transaction_id_owner_id_key'
);

CREATE TEMP TABLE phase_d_expected_baseline (constraint_count integer);
\if :prod_baseline
  INSERT INTO phase_d_expected_baseline VALUES (5);
\else
  INSERT INTO phase_d_expected_baseline VALUES (2);
\endif

DO $baseline_assertion$
DECLARE
  v_expected_count integer;
  v_actual_count integer;
BEGIN
  SELECT constraint_count INTO v_expected_count FROM phase_d_expected_baseline;
  SELECT count(*) INTO v_actual_count FROM phase_d_preexisting_constraints;
  IF v_actual_count <> v_expected_count THEN
    RAISE EXCEPTION 'Unexpected baseline: expected % audited constraints, found %.',
      v_expected_count, v_actual_count;
  END IF;
END;
$baseline_assertion$;

\ir ../../supabase/migrations/20261204035200_phase_d_constraint_reconciliation.sql
\ir ../../supabase/migrations/20261204035200_phase_d_constraint_reconciliation.sql

DO $schema_assertions$
DECLARE
  v_constraint_count integer;
BEGIN
  SELECT count(*)
    INTO v_constraint_count
    FROM (
      VALUES
        ('public.app_data'::regclass, 'app_data_owner_id_fkey', 'FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE'),
        ('public.credit_payment_reversals'::regclass, 'credit_payment_reversals_amount_check', 'CHECK (amount > 0)'),
        ('public.credit_payment_reversals'::regclass, 'credit_payment_reversals_fees_amount_check', 'CHECK (fees_amount >= 0)'),
        ('public.credit_payment_reversals'::regclass, 'credit_payment_reversals_interest_amount_check', 'CHECK (interest_amount >= 0)'),
        ('public.credit_payment_reversals'::regclass, 'credit_payment_reversals_principal_amount_check', 'CHECK (principal_amount >= 0)'),
        ('public.credit_contract_deletions'::regclass, 'credit_contract_deletions_owner_id_credit_id_key', 'UNIQUE (owner_id, credit_id)'),
        ('public.credit_payment_reversals'::regclass, 'credit_payment_reversals_transaction_id_owner_id_key', 'UNIQUE (transaction_id, owner_id)')
    ) AS expected(relation_oid, constraint_name, definition)
    JOIN pg_catalog.pg_constraint c
      ON c.conrelid = expected.relation_oid
     AND c.conname = expected.constraint_name
     AND pg_catalog.pg_get_constraintdef(c.oid, true) = expected.definition
     AND c.convalidated;

  IF v_constraint_count <> 7 THEN
    RAISE EXCEPTION 'Expected seven validated constraints, found %.', v_constraint_count;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM phase_d_preexisting_constraints before_migration
    LEFT JOIN pg_catalog.pg_constraint after_migration
      ON after_migration.oid = before_migration.oid
     AND after_migration.conname = before_migration.conname
     AND pg_catalog.pg_get_constraintdef(after_migration.oid, true) = before_migration.definition
    WHERE after_migration.oid IS NULL
  ) THEN
    RAISE EXCEPTION 'A pre-existing constraint was replaced or changed.';
  END IF;
END;
$schema_assertions$;

INSERT INTO auth.users (id)
VALUES ('00000000-0000-4000-8000-000000000001'),
       ('00000000-0000-4000-8000-000000000002');

SELECT set_config(
  'request.jwt.claim.sub',
  '00000000-0000-4000-8000-000000000001',
  false
);

INSERT INTO public.credit_contracts (
  id, owner_id, direction, name, principal, interest_mode, frequency,
  start_date, first_due_date, installment_count, rate, rate_unit,
  fixed_interest_amount, fee_per_installment, single_interest_mode,
  originated_cash, status, schedule_version, idempotency_key, request_hash
) VALUES (
  '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'payable', 'Synthetic contract', 1000, 'balance', 'monthly',
  '2026-01-01', '2026-02-01', 1, 0, 'annual_effective',
  0, 0, 'simple', false, 'active', 1,
  '20000000-0000-4000-8000-000000000001', 'synthetic-contract'
);

INSERT INTO public.credit_transactions (
  id, owner_id, credit_id, transaction_type, transaction_date, amount,
  principal_amount, interest_amount, fees_amount, cash_direction,
  allocation_mode, idempotency_key, request_hash
) VALUES
  (
    '30000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    'payment', '2026-02-01', 100, 100, 0, 0, 'outflow', 'automatic',
    '40000000-0000-4000-8000-000000000001', 'synthetic-payment-1'
  ),
  (
    '30000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    'payment', '2026-03-01', 100, 100, 0, 0, 'outflow', 'automatic',
    '40000000-0000-4000-8000-000000000002', 'synthetic-payment-2'
  );

INSERT INTO public.credit_payment_reversals (
  id, owner_id, credit_id, transaction_id, amount, principal_amount,
  interest_amount, fees_amount, reason, idempotency_key, request_hash
) VALUES (
  '50000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000001',
  100, 100, 0, 0, 'synthetic reversal',
  '60000000-0000-4000-8000-000000000001', 'synthetic-reversal'
);

INSERT INTO public.credit_contract_deletions (
  id, owner_id, credit_id, reason, snapshot, idempotency_key, request_hash
) VALUES (
  '70000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  'synthetic deletion', '{}'::jsonb,
  '80000000-0000-4000-8000-000000000001', 'synthetic-deletion'
);

INSERT INTO public.credit_contract_edits (
  id, owner_id, credit_id, snapshot, idempotency_key, request_hash
) VALUES (
  '90000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  '{}'::jsonb, 'a0000000-0000-4000-8000-000000000001', 'synthetic-edit'
);

DO $constraint_behavior$
DECLARE
  v_owner uuid := '00000000-0000-4000-8000-000000000001';
  v_credit uuid := '10000000-0000-4000-8000-000000000001';
  v_transaction uuid := '30000000-0000-4000-8000-000000000001';
BEGIN
  BEGIN
    INSERT INTO public.credit_contract_deletions (
      id, owner_id, credit_id, reason, snapshot, idempotency_key, request_hash
    ) VALUES (
      gen_random_uuid(), v_owner, v_credit, 'duplicate deletion', '{}'::jsonb,
      gen_random_uuid(), 'duplicate'
    );
    RAISE EXCEPTION 'Expected duplicate deletion key to fail.';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.credit_payment_reversals (
      id, owner_id, credit_id, transaction_id, amount, principal_amount,
      interest_amount, fees_amount, reason, idempotency_key, request_hash
    ) VALUES (
      gen_random_uuid(), v_owner, v_credit, v_transaction, 100, 100, 0, 0,
      'duplicate reversal', gen_random_uuid(), 'duplicate'
    );
    RAISE EXCEPTION 'Expected duplicate reversal key to fail.';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.credit_contract_edits (
      id, owner_id, credit_id, snapshot, idempotency_key, request_hash
    ) VALUES (
      gen_random_uuid(), v_owner, v_credit, '{}'::jsonb,
      'a0000000-0000-4000-8000-000000000001', 'duplicate'
    );
    RAISE EXCEPTION 'Expected duplicate edit idempotency key to fail.';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.credit_payment_reversals (
      id, owner_id, credit_id, transaction_id, amount, principal_amount,
      interest_amount, fees_amount, reason, idempotency_key, request_hash
    ) VALUES (
      gen_random_uuid(), v_owner, v_credit,
      '30000000-0000-4000-8000-000000000002',
      0, 0, 0, 0, 'invalid amount', gen_random_uuid(), 'invalid'
    );
    RAISE EXCEPTION 'Expected amount check to fail.';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.credit_payment_reversals (
      id, owner_id, credit_id, transaction_id, amount, principal_amount,
      interest_amount, fees_amount, reason, idempotency_key, request_hash
    ) VALUES (
      gen_random_uuid(), v_owner, v_credit,
      '30000000-0000-4000-8000-000000000002',
      100, 100, 0, -1, 'invalid fees', gen_random_uuid(), 'invalid'
    );
    RAISE EXCEPTION 'Expected fees check to fail.';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.credit_payment_reversals (
      id, owner_id, credit_id, transaction_id, amount, principal_amount,
      interest_amount, fees_amount, reason, idempotency_key, request_hash
    ) VALUES (
      gen_random_uuid(), v_owner, v_credit,
      '30000000-0000-4000-8000-000000000002',
      100, 100, -1, 0, 'invalid interest', gen_random_uuid(), 'invalid'
    );
    RAISE EXCEPTION 'Expected interest check to fail.';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.credit_payment_reversals (
      id, owner_id, credit_id, transaction_id, amount, principal_amount,
      interest_amount, fees_amount, reason, idempotency_key, request_hash
    ) VALUES (
      gen_random_uuid(), v_owner, v_credit,
      '30000000-0000-4000-8000-000000000002',
      100, -1, 0, 0, 'invalid principal', gen_random_uuid(), 'invalid'
    );
    RAISE EXCEPTION 'Expected principal check to fail.';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.app_data (owner_id, collection, id, data)
    VALUES ('00000000-0000-4000-8000-000000000099', 'expenses', 'orphan', '{}'::jsonb);
    RAISE EXCEPTION 'Expected owner foreign key to fail.';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;
END;
$constraint_behavior$;

INSERT INTO public.app_data (owner_id, collection, id, data)
VALUES (
  '00000000-0000-4000-8000-000000000002',
  'expenses',
  'cascade-check',
  '{}'::jsonb
);

DELETE FROM auth.users
WHERE id = '00000000-0000-4000-8000-000000000002';

DO $cascade_assertion$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.app_data
    WHERE owner_id = '00000000-0000-4000-8000-000000000002'
  ) THEN
    RAISE EXCEPTION 'ON DELETE CASCADE did not remove the synthetic app_data row.';
  END IF;
END;
$cascade_assertion$;

DO $restore_assertions$
DECLARE
  v_old_snapshot jsonb := '{
    "debts": {}, "payments": {}, "incomes": {}, "expenses": {}, "settings": {}
  }'::jsonb;
  v_full_snapshot jsonb;
  v_legacy_credit_snapshot jsonb;
  v_duplicate jsonb;
  v_bad_snapshot jsonb;
  v_rows integer;
BEGIN
  PERFORM public.restore_user_snapshot(v_old_snapshot);

  SELECT count(*) INTO v_rows FROM public.credit_contracts
  WHERE id = '10000000-0000-4000-8000-000000000001';
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'Legacy backup without credits did not preserve the synthetic contract.';
  END IF;

  v_full_snapshot := public.export_user_snapshot();
  v_legacy_credit_snapshot := jsonb_set(
    v_full_snapshot,
    '{credits}',
    (v_full_snapshot -> 'credits') - 'reversals' - 'deletions' - 'edits'
  );
  PERFORM public.restore_user_snapshot(v_legacy_credit_snapshot);

  IF (SELECT count(*) FROM public.credit_payment_reversals) <> 0
     OR (SELECT count(*) FROM public.credit_contract_deletions) <> 0
     OR (SELECT count(*) FROM public.credit_contract_edits) <> 0 THEN
    RAISE EXCEPTION 'Legacy credits backup did not default omitted audit sections to empty.';
  END IF;

  PERFORM public.restore_user_snapshot(v_full_snapshot);

  IF (SELECT count(*) FROM public.credit_payment_reversals) <> 1
     OR (SELECT count(*) FROM public.credit_contract_deletions) <> 1
     OR (SELECT count(*) FROM public.credit_contract_edits) <> 1 THEN
    RAISE EXCEPTION 'New backup did not restore each audit history exactly once.';
  END IF;

  v_duplicate := (v_full_snapshot #> '{credits,reversals,0}')
    || jsonb_build_object(
      'id', gen_random_uuid(),
      'idempotency_key', gen_random_uuid(),
      'request_hash', 'duplicate-reversal'
    );
  v_bad_snapshot := jsonb_set(
    v_full_snapshot,
    '{credits,reversals}',
    (v_full_snapshot #> '{credits,reversals}') || jsonb_build_array(v_duplicate)
  );
  BEGIN
    PERFORM public.restore_user_snapshot(v_bad_snapshot);
    RAISE EXCEPTION 'Expected duplicate reversal in backup to fail.';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  v_duplicate := (v_full_snapshot #> '{credits,deletions,0}')
    || jsonb_build_object(
      'id', gen_random_uuid(),
      'idempotency_key', gen_random_uuid(),
      'request_hash', 'duplicate-deletion'
    );
  v_bad_snapshot := jsonb_set(
    v_full_snapshot,
    '{credits,deletions}',
    (v_full_snapshot #> '{credits,deletions}') || jsonb_build_array(v_duplicate)
  );
  BEGIN
    PERFORM public.restore_user_snapshot(v_bad_snapshot);
    RAISE EXCEPTION 'Expected duplicate deletion in backup to fail.';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  v_duplicate := (v_full_snapshot #> '{credits,edits,0}')
    || jsonb_build_object('id', gen_random_uuid());
  v_bad_snapshot := jsonb_set(
    v_full_snapshot,
    '{credits,edits}',
    (v_full_snapshot #> '{credits,edits}') || jsonb_build_array(v_duplicate)
  );
  BEGIN
    PERFORM public.restore_user_snapshot(v_bad_snapshot);
    RAISE EXCEPTION 'Expected duplicate edit idempotency key in backup to fail.';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  IF (SELECT count(*) FROM public.credit_payment_reversals) <> 1
     OR (SELECT count(*) FROM public.credit_contract_deletions) <> 1
     OR (SELECT count(*) FROM public.credit_contract_edits) <> 1 THEN
    RAISE EXCEPTION 'A rejected backup changed or duplicated audit history.';
  END IF;
END;
$restore_assertions$;

SELECT 'phase-d-postgres-checks-passed' AS result;
