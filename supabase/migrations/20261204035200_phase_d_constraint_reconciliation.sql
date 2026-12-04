-- Align the audited integrity constraints in TEST and production.
-- Existing matching constraints are preserved; conflicting or equivalent
-- definitions under other names stop the migration instead of being replaced.
-- Foreign keys and checks are added NOT VALID, then validated.
DO $phase_d$
DECLARE
  v_spec record;
  v_constraint_oid oid;
  v_definition text;
  v_validated boolean;
  v_actual_expression text;
  v_expected_expression text;
BEGIN
  IF to_regclass('public.app_data') IS NULL
     OR to_regclass('public.credit_payment_reversals') IS NULL
     OR to_regclass('public.credit_contract_deletions') IS NULL
     OR to_regclass('auth.users') IS NULL THEN
    RAISE EXCEPTION 'Phase D reconciliation requires app_data, credit audit tables, and auth.users.';
  END IF;

  FOR v_spec IN
    SELECT *
    FROM (VALUES
      (
        'public.app_data'::regclass,
        'app_data_owner_id_fkey',
        'f',
        'FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE',
        true,
        NULL::text[]
      ),
      (
        'public.credit_payment_reversals'::regclass,
        'credit_payment_reversals_amount_check',
        'c',
        'CHECK (amount > 0)',
        true,
        NULL::text[]
      ),
      (
        'public.credit_payment_reversals'::regclass,
        'credit_payment_reversals_fees_amount_check',
        'c',
        'CHECK (fees_amount >= 0)',
        true,
        NULL::text[]
      ),
      (
        'public.credit_payment_reversals'::regclass,
        'credit_payment_reversals_interest_amount_check',
        'c',
        'CHECK (interest_amount >= 0)',
        true,
        NULL::text[]
      ),
      (
        'public.credit_payment_reversals'::regclass,
        'credit_payment_reversals_principal_amount_check',
        'c',
        'CHECK (principal_amount >= 0)',
        true,
        NULL::text[]
      ),
      (
        'public.credit_contract_deletions'::regclass,
        'credit_contract_deletions_owner_id_credit_id_key',
        'u',
        'UNIQUE (owner_id, credit_id)',
        false,
        ARRAY['owner_id', 'credit_id']::text[]
      ),
      (
        'public.credit_payment_reversals'::regclass,
        'credit_payment_reversals_transaction_id_owner_id_key',
        'u',
        'UNIQUE (transaction_id, owner_id)',
        false,
        ARRAY['transaction_id', 'owner_id']::text[]
      )
    ) AS expected(
      relation_oid,
      constraint_name,
      constraint_type,
      definition,
      validate_existing,
      unique_columns
    )
  LOOP
    SELECT c.oid, pg_catalog.pg_get_constraintdef(c.oid, true), c.convalidated
      INTO v_constraint_oid, v_definition, v_validated
      FROM pg_catalog.pg_constraint c
      WHERE c.conrelid = v_spec.relation_oid
        AND c.conname = v_spec.constraint_name;

    IF FOUND THEN
      IF v_spec.constraint_type = 'f' THEN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_catalog.pg_constraint c
          WHERE c.oid = v_constraint_oid
            AND c.contype = 'f'
            AND c.confrelid = to_regclass('auth.users')
            AND c.confdeltype = 'c'
            AND (
              SELECT array_agg(a.attname::text ORDER BY key.ordinal)
              FROM unnest(c.conkey) WITH ORDINALITY AS key(attnum, ordinal)
              JOIN pg_catalog.pg_attribute a
                ON a.attrelid = c.conrelid AND a.attnum = key.attnum
            ) = ARRAY['owner_id']::text[]
            AND (
              SELECT array_agg(a.attname::text ORDER BY key.ordinal)
              FROM unnest(c.confkey) WITH ORDINALITY AS key(attnum, ordinal)
              JOIN pg_catalog.pg_attribute a
                ON a.attrelid = c.confrelid AND a.attnum = key.attnum
            ) = ARRAY['id']::text[]
        ) THEN
          RAISE EXCEPTION 'Constraint % on % has a different definition; manual review required.',
            v_spec.constraint_name, v_spec.relation_oid;
        END IF;
      ELSIF v_spec.constraint_type = 'c' THEN
        v_actual_expression := regexp_replace(
          regexp_replace(
            regexp_replace(
              pg_catalog.pg_get_expr(
                (SELECT c.conbin FROM pg_catalog.pg_constraint c WHERE c.oid = v_constraint_oid),
                v_spec.relation_oid,
                true
              ),
              '::(smallint|integer|bigint|numeric)', '', 'gi'
            ),
            '[[:space:]\(\)]', '', 'g'
          ),
          '"', '', 'g'
        );
        v_expected_expression := regexp_replace(
          regexp_replace(
            substring(v_spec.definition from '^CHECK \((.*)\)$'),
            '[[:space:]\(\)]', '', 'g'
          ),
          '"', '', 'g'
        );
        IF v_actual_expression IS DISTINCT FROM v_expected_expression THEN
          RAISE EXCEPTION 'Constraint % on % has a different definition; manual review required.',
            v_spec.constraint_name, v_spec.relation_oid;
        END IF;
      ELSIF v_definition IS DISTINCT FROM v_spec.definition THEN
        RAISE EXCEPTION 'Constraint % on % has a different definition; manual review required.',
          v_spec.constraint_name, v_spec.relation_oid;
      END IF;

      IF v_spec.validate_existing AND NOT v_validated THEN
        EXECUTE pg_catalog.format(
          'ALTER TABLE %s VALIDATE CONSTRAINT %I',
          v_spec.relation_oid,
          v_spec.constraint_name
        );
      END IF;
      CONTINUE;
    END IF;

    IF v_spec.constraint_type = 'f' AND EXISTS (
      SELECT 1
      FROM pg_catalog.pg_constraint c
      WHERE c.conrelid = v_spec.relation_oid
        AND c.contype = 'f'
        AND c.confrelid = to_regclass('auth.users')
        AND c.confdeltype = 'c'
        AND (
          SELECT array_agg(a.attname::text ORDER BY key.ordinal)
          FROM unnest(c.conkey) WITH ORDINALITY AS key(attnum, ordinal)
          JOIN pg_catalog.pg_attribute a
            ON a.attrelid = c.conrelid AND a.attnum = key.attnum
        ) = ARRAY['owner_id']::text[]
        AND (
          SELECT array_agg(a.attname::text ORDER BY key.ordinal)
          FROM unnest(c.confkey) WITH ORDINALITY AS key(attnum, ordinal)
          JOIN pg_catalog.pg_attribute a
            ON a.attrelid = c.confrelid AND a.attnum = key.attnum
        ) = ARRAY['id']::text[]
    ) THEN
      RAISE EXCEPTION 'Equivalent constraint for % already exists under another name.',
        v_spec.constraint_name;
    END IF;

    IF v_spec.constraint_type = 'c' AND EXISTS (
      SELECT 1
      FROM pg_catalog.pg_constraint c
      WHERE c.conrelid = v_spec.relation_oid
        AND c.contype = 'c'
        AND regexp_replace(
          regexp_replace(
            regexp_replace(
              pg_catalog.pg_get_expr(c.conbin, c.conrelid, true),
              '::(smallint|integer|bigint|numeric)', '', 'gi'
            ),
            '[[:space:]\(\)]', '', 'g'
          ),
          '"', '', 'g'
        ) = regexp_replace(
          regexp_replace(substring(v_spec.definition from '^CHECK \((.*)\)$'), '[[:space:]\(\)]', '', 'g'),
          '"', '', 'g'
        )
    ) THEN
      RAISE EXCEPTION 'Equivalent constraint for % already exists under another name.',
        v_spec.constraint_name;
    END IF;

    IF v_spec.constraint_type = 'u' AND EXISTS (
      SELECT 1
      FROM pg_catalog.pg_constraint c
      WHERE c.conrelid = v_spec.relation_oid
        AND c.contype = 'u'
        AND pg_catalog.pg_get_constraintdef(c.oid, true) = v_spec.definition
    ) THEN
      RAISE EXCEPTION 'Equivalent constraint for % already exists under another name.',
        v_spec.constraint_name;
    END IF;

    IF v_spec.constraint_type = 'u' AND (
      EXISTS (
        SELECT 1
        FROM pg_catalog.pg_constraint c
        WHERE c.conrelid = v_spec.relation_oid
          AND c.contype = 'u'
          AND (
            SELECT array_agg(a.attname::text ORDER BY key.ordinal)
            FROM unnest(c.conkey) WITH ORDINALITY AS key(attnum, ordinal)
            JOIN pg_catalog.pg_attribute a
              ON a.attrelid = c.conrelid AND a.attnum = key.attnum
          ) = v_spec.unique_columns
      )
      OR EXISTS (
        SELECT 1
        FROM pg_catalog.pg_index i
        WHERE i.indrelid = v_spec.relation_oid
          AND i.indisunique
          AND i.indisvalid
          AND i.indisready
          AND i.indpred IS NULL
          AND i.indexprs IS NULL
          AND i.indnkeyatts = cardinality(v_spec.unique_columns)
          AND (
            SELECT array_agg(a.attname::text ORDER BY key.ordinal)
            FROM unnest(i.indkey::smallint[]) WITH ORDINALITY AS key(attnum, ordinal)
            JOIN pg_catalog.pg_attribute a
              ON a.attrelid = i.indrelid AND a.attnum = key.attnum
            WHERE key.ordinal <= i.indnkeyatts
          ) = v_spec.unique_columns
      )
    ) THEN
      RAISE EXCEPTION 'Equivalent unique key for % already exists; manual review required.',
        v_spec.constraint_name;
    END IF;

    EXECUTE pg_catalog.format(
      'ALTER TABLE %s ADD CONSTRAINT %I %s%s',
      v_spec.relation_oid,
      v_spec.constraint_name,
      v_spec.definition,
      CASE WHEN v_spec.validate_existing THEN ' NOT VALID' ELSE '' END
    );

    IF v_spec.validate_existing THEN
      EXECUTE pg_catalog.format(
        'ALTER TABLE %s VALIDATE CONSTRAINT %I',
        v_spec.relation_oid,
        v_spec.constraint_name
      );
    END IF;
  END LOOP;
END;
$phase_d$;
