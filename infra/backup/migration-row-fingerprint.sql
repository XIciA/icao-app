-- Load after the rehearsal schema, preservation_context and approved_ai_scrubs
-- exist. The caller supplies the original column list and uses alias t. Keep
-- the existing per-row MD5 and ordered aggregate MD5 around this expression.
-- This avoids reconstructing large JSONB trees; it is not a memory limit.
CREATE OR REPLACE FUNCTION icao_rehearsal.row_text_expression(
  schema_name text, table_name text, allowed_columns text[], before_image boolean
) RETURNS text LANGUAGE plpgsql STABLE STRICT AS $function$
DECLARE
  target regclass;
  change_catalog boolean := false;
  column_info record;
  base_type oid;
  parent_type oid;
  value_expression text;
  field_expressions text[] := ARRAY[]::text[];
BEGIN
  target := to_regclass(format('%I.%I', schema_name, table_name));
  IF target IS NULL THEN
    RAISE EXCEPTION 'migration_fingerprint_relation_missing: %.%', schema_name, table_name;
  END IF;

  IF schema_name = 'public'
      AND table_name IN ('commerce_products', 'commerce_channel_products') THEN
    SELECT apply_0042 INTO STRICT change_catalog
    FROM icao_rehearsal.preservation_context;
  END IF;

  -- Let PostgreSQL determine JSONB key order, including non-ASCII identifiers.
  -- Only column names and nulls enter this small object, never row payloads.
  FOR column_info IN
    WITH columns AS (
      SELECT a.attname, a.atttypid
      FROM pg_catalog.pg_attribute a
      WHERE a.attrelid = target AND a.attnum > 0 AND NOT a.attisdropped
        AND a.attname = ANY (allowed_columns)
    ), native_order AS (
      SELECT entry.key, entry.ordinality
      FROM pg_catalog.jsonb_each((
        SELECT COALESCE(pg_catalog.jsonb_object_agg(attname, NULL::jsonb), '{}'::jsonb)
        FROM columns
      )) WITH ORDINALITY AS entry(key, value, ordinality)
    )
    SELECT c.attname, c.atttypid
    FROM native_order n JOIN columns c ON c.attname = n.key
    ORDER BY n.ordinality
  LOOP
    -- Domains over JSONB have the same canonical text and can also avoid the
    -- to_jsonb conversion. Other types retain PostgreSQL's JSON conversion.
    base_type := column_info.atttypid;
    LOOP
      SELECT typbasetype INTO STRICT parent_type
      FROM pg_catalog.pg_type WHERE oid = base_type;
      EXIT WHEN parent_type = 0;
      base_type := parent_type;
    END LOOP;
    value_expression := CASE WHEN base_type = 'jsonb'::regtype
      THEN format('t.%I::jsonb::text', column_info.attname)
      ELSE format('pg_catalog.to_jsonb(t.%I)::text', column_info.attname) END;

    -- Exactly the approved 0042 substitutions from preservation_row. The
    -- scalar #>> extraction preserves the original JSON-to-text cast semantics.
    IF change_catalog THEN
      IF column_info.attname = 'updated_at' THEN
        value_expression := quote_literal('"approved_0042_transaction"');
      ELSIF before_image AND column_info.attname = 'active' THEN
        value_expression := CASE WHEN table_name = 'commerce_products' THEN
          'pg_catalog.to_jsonb((pg_catalog.to_jsonb(t.duration_days) #>> ''{}'')::integer IN (7,31,93))::text'
        ELSE
          'pg_catalog.to_jsonb((pg_catalog.to_jsonb(t.product_key) #>> ''{}'') IN (''membership_7d_v1'',''membership_31d_v1'',''membership_93d_v1''))::text'
        END;
      ELSIF before_image AND table_name = 'commerce_products'
          AND column_info.attname = 'base_price_cny_fen' THEN
        value_expression := 'pg_catalog.to_jsonb(CASE (pg_catalog.to_jsonb(t.duration_days) #>> ''{}'')::integer'
          || ' WHEN 31 THEN 15800 WHEN 93 THEN 35800'
          || ' ELSE (pg_catalog.to_jsonb(t.base_price_cny_fen) #>> ''{}'')::integer END)::text';
      END IF;
    END IF;

    -- Only the approved reservation BEFORE images receive JSON null. AFTER
    -- images retain the actual payload; separate scope/time checks still run.
    IF before_image AND schema_name = 'public' AND table_name = 'ai_point_reservations'
        AND column_info.attname = 'result_payload' THEN
      value_expression := 'CASE WHEN EXISTS ('
        || 'SELECT 1 FROM icao_rehearsal.approved_ai_scrubs approved'
        || ' WHERE approved.reservation_id = (pg_catalog.to_jsonb(t.id) #>> ''{}'')::uuid)'
        || ' THEN ''null'' ELSE ' || value_expression || ' END';
    END IF;

    field_expressions := array_append(field_expressions, format('%L || COALESCE(%s, %L)',
      pg_catalog.to_jsonb(column_info.attname)::text || ': ', value_expression, 'null'));
  END LOOP;

  IF cardinality(field_expressions) = 0 THEN RETURN quote_literal('{}'); END IF;
  -- VARIADIC avoids concat_ws's fixed argument limit on wider tables.
  RETURN quote_literal('{') || ' || pg_catalog.concat_ws(' || quote_literal(', ')
    || ', VARIADIC ARRAY[' || array_to_string(field_expressions, ', ') || ']::text[]) || '
    || quote_literal('}');
END
$function$;
