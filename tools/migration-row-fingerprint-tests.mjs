import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { before, after } from 'node:test';

const source = readFileSync(new URL('../scripts/rehearse-production-migrations.sh', import.meta.url), 'utf8');
const helperSql = readFileSync(new URL('../infra/backup/migration-row-fingerprint.sql', import.meta.url), 'utf8');
const extractSql = name => {
  const start = `cat > "$${name}" <<'SQL'\n`;
  const body = source.split(start)[1]?.split('\nSQL')[0];
  assert.ok(body, `missing_actual_rehearsal_sql:${name}`);
  if (name !== 'fingerprint_before_sql') return body;
  const append = source.split(`cat >> "$${name}" <<'SQL'\n`)[1]?.split('\nSQL')[0];
  assert.ok(append, 'missing_actual_capture_append');
  assert.ok(source.includes('cat "$work_dir/infra/backup/migration-row-fingerprint.sql" >> "$fingerprint_before_sql"'));
  return `${body}\n${helperSql}\n${append}`;
};
const beforeSql = extractSql('fingerprint_before_sql');
const afterSql = extractSql('fingerprint_after_sql');
const migration42 = readFileSync(new URL('../services/api/drizzle/0042_weekly_ai_allowance.sql', import.meta.url), 'utf8');
const migration45 = readFileSync(new URL('../services/api/drizzle/0045_ai_operation_privacy.sql', import.meta.url), 'utf8');
const migration50 = readFileSync(new URL('../services/api/drizzle/0050_wechat_day_pass.sql', import.meta.url), 'utf8');
// macOS TMPDIR can exceed PostgreSQL's Unix socket path limit.
const root = mkdtempSync(join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'icao-preserve-'));
const data = join(root, 'data');
const socket = join(root, 'socket');
let port;
let started = false;

function psql(sql, flags = { apply42: true, apply45: true }) {
  return spawnSync('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1',
    '-v', `apply_0042=${flags.apply42}`, '-v', `apply_0045=${flags.apply45}`, '-v', `apply_0050=${flags.apply50 ?? false}`,
    '-h', socket, '-p', String(port), '-U', 'postgres', '-d', 'postgres'],
  { input: sql, encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } });
}

before(async () => {
  port = await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const selected = server.address().port;
      server.close(error => error ? reject(error) : resolve(selected));
    });
  });
  mkdirSync(socket);
  execFileSync('initdb', ['-D', data, '-A', 'trust', '-U', 'postgres', '--no-locale'], { stdio: 'ignore' });
  const serverLog = join(root, 'postgres.log');
  const start = spawnSync('pg_ctl', ['-D', data, '-l', serverLog, '-o', `-F -k ${socket} -p ${port} -h 127.0.0.1`, '-w', 'start'], { encoding: 'utf8' });
  assert.equal(start.status, 0, `${start.stderr}\n${readFileSync(serverLog, 'utf8')}`);
  started = true;
  const roles = psql('CREATE ROLE anon; CREATE ROLE authenticated;');
  assert.equal(roles.status, 0, roles.stderr);
});
after(() => {
  if (started) execFileSync('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'], { stdio: 'ignore' });
  rmSync(root, { recursive: true, force: true });
});

test('fingerprint connection budget is bounded and does not leak into ordinary queries', () => {
  const role = psql('CREATE ROLE supabase_admin LOGIN SUPERUSER;');
  assert.equal(role.status, 0, role.stderr);
  const functions = source.slice(source.indexOf('query_scalar() {'), source.indexOf('stage=pre_plan\n'));
  assert.match(functions, /fingerprint_statement_timeout_ms=2700000/u);
  const input = join(root, 'timeout-fixture.sql');
  writeFileSync(input, 'SHOW statement_timeout; SELECT pg_sleep(0.1);\n');
  const script = `set -eu\ndatabase_name=postgres\napply_0042=false\napply_0045=false\napply_0050=false\n`
    + 'isolated_pg() { "$@"; }\n' + functions
    + '\nfingerprint_statement_timeout_ms=300\nrun_sql_file "$TIMEOUT_FIXTURE"\nquery_scalar "SHOW statement_timeout"\nquery_scalar "SELECT pg_sleep(0.1)"\n';
  const result = spawnSync('/bin/sh', ['-c', script], { encoding: 'utf8', env: {
    ...process.env, PGHOST: socket, PGPORT: String(port), PGOPTIONS: '-c statement_timeout=50',
    TIMEOUT_FIXTURE: input,
  } });
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /300ms/u);
  assert.match(result.stdout, /50ms/u);
  assert.match(result.stderr, /canceling statement due to statement timeout/u);
});

// Small pre-0042 fixtures execute the unmodified migration SQL, not a mock of it.
const fixture = `
DROP SCHEMA IF EXISTS icao_rehearsal CASCADE;
DROP SCHEMA public CASCADE;
CREATE SCHEMA public;
CREATE TABLE accounts (id uuid PRIMARY KEY, ai_result_generation integer NOT NULL, note text);
INSERT INTO accounts VALUES
 ('00000000-0000-4000-8000-000000000001',1,'already cleared'),
 ('00000000-0000-4000-8000-000000000002',0,'must keep');
CREATE TABLE ai_point_reservations (id uuid PRIMARY KEY, account_id uuid, result_payload jsonb, reserved_points integer);
INSERT INTO ai_point_reservations VALUES
 ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','{"text":"previously deleted"}',5),
 ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000002','{"text":"retain this answer"}',8);
CREATE TABLE ops_staff_accounts (id uuid PRIMARY KEY);
CREATE TABLE commerce_orders (id uuid PRIMARY KEY, amount_fen integer NOT NULL);
INSERT INTO commerce_orders VALUES ('00000000-0000-4000-8000-000000000021',16800);
CREATE TABLE ai_point_batches (id uuid PRIMARY KEY, source_type text CONSTRAINT ai_point_batches_source_check CHECK (source_type IN ('trial','membership','compensation')));
CREATE TABLE commerce_products (product_key text PRIMARY KEY, duration_days integer, base_price_cny_fen integer, active boolean, updated_at timestamptz, title text);
INSERT INTO commerce_products VALUES
 ('membership_7d_v1',7,6800,true,'2026-01-01','seven'),
 ('membership_15d_v1',15,9800,true,'2026-01-01','legacy fifteen'),
 ('membership_31d_v1',31,16800,true,'2026-01-01','thirty one'),
 ('membership_62d_v1',62,29800,true,'2026-01-01','legacy sixty two'),
 ('membership_93d_v1',93,39800,true,'2026-01-01','ninety three');
CREATE TABLE commerce_channel_products (product_key text PRIMARY KEY, active boolean, updated_at timestamptz, provider_product_id text);
INSERT INTO commerce_channel_products SELECT product_key,true,updated_at,'apple.' || product_key FROM commerce_products;
ALTER TABLE commerce_products
  ADD display_name text,
  ADD ai_point_rule_version text,
  ADD ai_point_batch_count integer,
  ADD ai_point_batch_interval_days integer,
  ADD ai_points_per_batch integer,
  ADD created_at timestamptz DEFAULT now(),
  ALTER active SET DEFAULT true,
  ALTER updated_at SET DEFAULT now();
`;
const assertFingerprints = `
DO $verify$ BEGIN
  IF EXISTS (
    SELECT 1 FROM icao_rehearsal.table_fingerprints_before b
    LEFT JOIN icao_rehearsal.table_fingerprints_after a USING (schema_name, table_name)
    WHERE a.table_name IS NULL OR b.row_count IS DISTINCT FROM a.row_count
      OR b.content_digest IS DISTINCT FROM a.content_digest
  ) THEN RAISE EXCEPTION 'preserved_row_fingerprints_mismatch'; END IF;
END $verify$;
`;
function scenario({ apply42 = true, apply45 = true, apply50 = false, preApplied50 = false, setup = '', mutation = '', migrationOverride } = {}) {
  const preApplied = `${apply42 ? '' : migration42}\n${apply45 ? '' : migration45}\n${preApplied50 ? migration50 : ''}`;
  const pending = migrationOverride ?? `${apply42 ? migration42 : ''}\n${apply45 ? migration45 : ''}\n${apply50 ? migration50 : ''}`;
  return psql(`${fixture}
    ${setup}
    BEGIN; ${preApplied} COMMIT;
    ${beforeSql}
    UPDATE icao_rehearsal.preservation_context SET migration_started_at=clock_timestamp();
    BEGIN; ${pending} COMMIT;
    UPDATE icao_rehearsal.preservation_context SET migration_finished_at=clock_timestamp();
    ${mutation}
    ${afterSql}
    ${assertFingerprints}
  `, { apply42, apply45, apply50 });
}
function passes(result) { assert.equal(result.status, 0, result.stderr); }
function fails(result, reason = /preserved_row_fingerprints_mismatch/u) {
  assert.notEqual(result.status, 0, 'unexpected migration preservation success');
  assert.match(result.stderr, reason);
}

// Frozen pre-optimization definitions: compare PostgreSQL's actual canonical
// text and hashes, not JavaScript JSON serialization or jsonb numeric equality.
const legacyProjection = `
CREATE FUNCTION icao_rehearsal.project_row_legacy(row_json jsonb, allowed_columns text[])
RETURNS jsonb LANGUAGE sql IMMUTABLE STRICT AS $legacy$
  SELECT COALESCE(jsonb_object_agg(entry.key, entry.value ORDER BY entry.key), '{}'::jsonb)
  FROM jsonb_each(row_json) AS entry WHERE entry.key = ANY (allowed_columns)
$legacy$;
`;
const legacyPreservation = `
CREATE FUNCTION icao_rehearsal.preservation_row_legacy(
  schema_name text, table_name text, row_json jsonb, before_image boolean
) RETURNS jsonb LANGUAGE plpgsql STABLE STRICT AS $legacy$
DECLARE change_catalog boolean;
BEGIN
  SELECT apply_0042 INTO change_catalog FROM icao_rehearsal.preservation_context;
  IF schema_name = 'public' AND change_catalog
      AND table_name IN ('commerce_products', 'commerce_channel_products') THEN
    IF before_image THEN
      IF table_name = 'commerce_products' THEN
        row_json := row_json || jsonb_build_object(
          'active', (row_json->>'duration_days')::integer IN (7,31,93),
          'base_price_cny_fen', CASE (row_json->>'duration_days')::integer
            WHEN 31 THEN 15800 WHEN 93 THEN 35800
            ELSE (row_json->>'base_price_cny_fen')::integer END);
      ELSE
        row_json := row_json || jsonb_build_object('active', row_json->>'product_key'
          IN ('membership_7d_v1','membership_31d_v1','membership_93d_v1'));
      END IF;
    END IF;
    row_json := jsonb_set(row_json, '{updated_at}', '"approved_0042_transaction"');
  END IF;
  IF before_image AND schema_name = 'public' AND table_name = 'ai_point_reservations'
      AND EXISTS (SELECT 1 FROM icao_rehearsal.approved_ai_scrubs
        WHERE reservation_id = (row_json->>'id')::uuid) THEN
    row_json := jsonb_set(row_json, '{result_payload}', 'null'::jsonb);
  END IF;
  RETURN row_json;
END $legacy$;
`;

test('actual pending 0042 and 0045 pass with all unchanged fields retained', () => passes(scenario()));
test('a wrong new catalog price fails', () => fails(scenario({ mutation: "UPDATE commerce_products SET base_price_cny_fen=1 WHERE duration_days=31;" })));
test('a wrong active channel mapping fails', () => fails(scenario({ mutation: "UPDATE commerce_channel_products SET active=true WHERE product_key='membership_15d_v1';" })));
test('changing a non-target AI answer fails', () => fails(scenario({ mutation: "UPDATE ai_point_reservations SET result_payload=NULL WHERE account_id='00000000-0000-4000-8000-000000000002';" })));
test('changing an unrelated field fails', () => fails(scenario({ mutation: "UPDATE commerce_orders SET amount_fen=1;" })));
test('the scrub exception does not hide other changes to the target reservation', () => fails(scenario({ mutation: "UPDATE ai_point_reservations SET reserved_points=1 WHERE account_id='00000000-0000-4000-8000-000000000001';" })));
test('deleting an existing row fails', () => fails(scenario({ mutation: "DELETE FROM commerce_products WHERE duration_days=15;" })));
test('deleting an existing table fails', () => fails(scenario({ mutation: 'DROP TABLE commerce_orders;' })));
test('actual capture preserves zero-column tables and their duplicate rows', () => {
  const setup = 'CREATE TABLE zero_columns (); INSERT INTO zero_columns DEFAULT VALUES; INSERT INTO zero_columns DEFAULT VALUES; CREATE TABLE empty_zero_columns ();';
  passes(scenario({ setup }));
  fails(scenario({ setup, mutation: 'INSERT INTO zero_columns DEFAULT VALUES;' }));
  fails(scenario({ setup, mutation: 'DELETE FROM zero_columns;' }));
});
test('deleting an original column from an empty table is detected', () => {
  const setup = 'CREATE TABLE empty_columns (id integer, note text);';
  passes(scenario({ setup, mutation: 'ALTER TABLE empty_columns ADD COLUMN allowed_new_column integer;' }));
  fails(scenario({ setup, mutation: 'ALTER TABLE empty_columns DROP COLUMN note;' }), /original_column_missing/u);
});
test('catalog time outside the exact migration transaction fails', () => fails(scenario({ mutation: "UPDATE commerce_products SET updated_at='2000-01-01' WHERE duration_days=7;" }), /catalog_timestamp_mismatch/u));
test('failing to scrub a target AI answer fails', () => fails(scenario({ mutation: "UPDATE ai_point_reservations SET result_payload='{}' WHERE account_id='00000000-0000-4000-8000-000000000001';" }), /ai_scrub_scope_mismatch/u));
test('marking a non-target AI answer as deleted fails', () => fails(scenario({ mutation: "UPDATE ai_point_reservations SET result_deleted_at=now() WHERE account_id='00000000-0000-4000-8000-000000000002';" }), /ai_scrub_scope_mismatch/u));
test('0045-only pending works without re-normalizing an already-applied 0042', () => passes(scenario({ apply42: false })));
test('already-applied catalog timestamp remains protected', () => fails(scenario({ apply42: false, mutation: 'UPDATE commerce_products SET updated_at=now();' })));
test('neither previously-applied migration grants a continuing exception', () => {
  passes(scenario({ apply42: false, apply45: false }));
  fails(scenario({ apply42: false, apply45: false, mutation: 'UPDATE commerce_products SET base_price_cny_fen=1;' }));
  fails(scenario({ apply42: false, apply45: false, mutation: "UPDATE ai_point_reservations SET result_payload='{}' WHERE result_payload IS NOT NULL;" }));
});
const dayPassOnly = { apply42: false, apply45: false, apply50: true };
test('0050 permits only its verified new row while preserving all existing rows', () => {
  passes(scenario(dayPassOnly));
  passes(scenario({ apply50: true }));
  fails(scenario({ ...dayPassOnly, mutation: "UPDATE commerce_products SET base_price_cny_fen=1 WHERE duration_days=31;" }));
});
test('0050 rejects malformed or missing inserted product data and timestamps', () => {
  for (const mutation of [
    "UPDATE commerce_products SET base_price_cny_fen=2 WHERE duration_days=1;",
    "UPDATE commerce_products SET display_name='wrong' WHERE duration_days=1;",
    "UPDATE commerce_products SET created_at='2000-01-01' WHERE duration_days=1;",
    "DELETE FROM commerce_products WHERE duration_days=1;",
  ]) fails(scenario({ ...dayPassOnly, mutation }), /day_pass_insert_mismatch/u);
});
test('0050 does not exempt any additional inserted row or Apple mapping', () => {
  fails(scenario({ ...dayPassOnly, mutation: "INSERT INTO commerce_products(product_key) VALUES ('unapproved');" }));
  fails(scenario({ ...dayPassOnly, mutation: "INSERT INTO commerce_channel_products(product_key,active) VALUES ('membership_1d_v1',true);" }));
});
test('0050 never exempts a pre-existing day pass or subsequent mutations', () => {
  fails(scenario({ ...dayPassOnly, preApplied50: true }), /day_pass_already_present/u);
  passes(scenario({ apply42: false, apply45: false, preApplied50: true }));
  fails(scenario({ apply42: false, apply45: false, preApplied50: true,
    mutation: "UPDATE commerce_products SET base_price_cny_fen=2 WHERE duration_days=1;" }));
});

test('all approved transformations are byte-identical to the frozen original before projection', () => {
  passes(psql(`${fixture}\n${beforeSql}\n${legacyProjection}\n${legacyPreservation}
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE auth.commerce_products (LIKE public.commerce_products INCLUDING ALL);
    INSERT INTO auth.commerce_products SELECT * FROM public.commerce_products;
    DO $compare$
    DECLARE change_flag boolean; before_image boolean; target record; allowed text[];
      expression text; mismatches bigint;
    BEGIN
      FOREACH change_flag IN ARRAY ARRAY[true,false] LOOP
        UPDATE icao_rehearsal.preservation_context SET apply_0042=change_flag;
        FOREACH before_image IN ARRAY ARRAY[true,false] LOOP
          FOR target IN SELECT * FROM (VALUES
            ('public','commerce_products'),('public','commerce_channel_products'),
            ('public','ai_point_reservations'),('public','commerce_orders'),
            ('auth','commerce_products')) x(schema_name,table_name) LOOP
            FOR allowed IN
              SELECT array_agg(column_name ORDER BY ordinal_position) FROM information_schema.columns
                WHERE table_schema=target.schema_name AND table_name=target.table_name
              UNION ALL SELECT ARRAY['product_key','active','base_price_cny_fen','result_payload','id',NULL,'id']
              UNION ALL SELECT ARRAY[]::text[]
            LOOP
              expression:=icao_rehearsal.row_text_expression(target.schema_name,target.table_name,allowed,before_image);
              EXECUTE format('SELECT count(*) FROM %I.%I t WHERE %s IS DISTINCT FROM
                icao_rehearsal.project_row_legacy(icao_rehearsal.preservation_row_legacy($1,$2,to_jsonb(t),$3),$4)::text',
                target.schema_name,target.table_name,expression)
                INTO mismatches USING target.schema_name,target.table_name,before_image,allowed;
              IF mismatches<>0 THEN RAISE EXCEPTION 'approved_canonical_mismatch %.%',target.schema_name,target.table_name;END IF;
            END LOOP;
          END LOOP;
        END LOOP;
      END LOOP;
    END $compare$;
    DROP SCHEMA auth CASCADE;
  `));
});

const typeCases = String.raw`
CREATE TYPE public.prototype_enum AS ENUM ('one','二','quote"');
CREATE TYPE public.prototype_composite AS (x integer, j jsonb, s text);
CREATE DOMAIN public.prototype_jsonb_domain AS jsonb;
CREATE DOMAIN public.prototype_numeric_domain AS numeric(20,4);
CREATE TABLE public.prototype_types (
  id integer, "b" text, "aa" text, "é" text, "飞行" text, "quote""slash\line" text,
  j jsonb, raw_json json, jdomain prototype_jsonb_domain,
  n numeric, ndomain prototype_numeric_domain, f double precision, r real,
  flag boolean, small smallint, big bigint, bytes bytea, u uuid,
  d date, ts timestamp, tz timestamptz, ti time, tiz timetz, span interval,
  ip inet, network cidr, mac macaddr, bits bit(5), varying_bits varbit,
  en prototype_enum, ints integer[], js jsonb[], ens prototype_enum[],
  rng int4range, mr int4multirange, doc xml, composite prototype_composite,
  search tsvector, geom point, ch char(5), v varchar(20)
);
INSERT INTO prototype_types
SELECT g, E'quote"\\\n\t'||g, CASE WHEN g%3=0 THEN NULL ELSE 'null' END,
       'éé'||g,'飞行🛩'||g,E'\b\f\r\n\t\\"',
       jsonb_build_object('z',jsonb_build_array(g,NULL,1.00),'aa',g::numeric/7,'短',md5(g::text)),
       '{"z":1,"z":2,"n":1.000,"array":[null,"x"]}'::json,
       jsonb_build_object('domain',g),
       CASE g%4 WHEN 0 THEN 'NaN'::numeric WHEN 1 THEN '-Infinity'::numeric WHEN 2 THEN 'Infinity'::numeric ELSE (g::numeric/13)::numeric(20,8) END,
       g::numeric/10,
       CASE g%4 WHEN 0 THEN 'NaN'::float8 WHEN 1 THEN 'Infinity'::float8 WHEN 2 THEN '-Infinity'::float8 ELSE -0.0::float8 END,
       (g::numeric/9)::real, g%2=0, g::smallint, 9223372036854775807::bigint-g,
       decode(md5(g::text),'hex'),md5(g::text)::uuid,
       CASE WHEN g%7=0 THEN 'infinity'::date ELSE '2026-01-01'::date+g END,
       '2026-01-01 12:34:56.123456'::timestamp+g*interval '1 minute',
       '2026-01-01 12:34:56.123456+05:30'::timestamptz+g*interval '1 minute',
       '12:34:56.123456'::time,'12:34:56.123456+05:30'::timetz,
       g*interval '-1 month 2 days 03:04:05.1234',
       '2001:db8::1/64'::inet,'10.0.0.0/8'::cidr,'08:00:2b:01:02:03'::macaddr,
       B'10101',B'1010011','二'::prototype_enum,ARRAY[g,NULL,-g],
       ARRAY['{"n":1.00}'::jsonb,NULL,'null'::jsonb],ARRAY['one'::prototype_enum,NULL],
       int4range(g,g+3),int4multirange(int4range(g,g+3)),
       NULL::xml,
       ROW(g,jsonb_build_object('nested',g),'s"')::prototype_composite,
       to_tsvector('simple','alpha beta alpha'),point(g,g::float8/3),'x','v'||g
FROM generate_series(1,256)g;
-- Full SQL-NULL row content (the composite row itself still exists).
INSERT INTO prototype_types DEFAULT VALUES;
CREATE TABLE prototype_empty ();
INSERT INTO prototype_empty DEFAULT VALUES;
DO $verify$
DECLARE
  target regclass;
  allowed text[];
  all_columns text[];
  row_expression text;
  comparison record;
  checked bigint:=0;
  mode text;
BEGIN
  FOREACH mode IN ARRAY ARRAY['UTC','Asia/Shanghai','America/New_York'] LOOP
    PERFORM set_config('TimeZone',mode,true);
    FOREACH target IN ARRAY ARRAY['prototype_types'::regclass,'prototype_empty'::regclass] LOOP
      SELECT coalesce(array_agg(attname ORDER BY attnum),ARRAY[]::text[]) INTO all_columns
      FROM pg_attribute WHERE attrelid=target AND attnum>0 AND NOT attisdropped;
      FOR pass IN 1..2 LOOP
        allowed:=all_columns;
        IF pass=2 THEN SELECT coalesce(array_agg(value ORDER BY ordinal DESC),ARRAY[]::text[]) INTO allowed FROM unnest(all_columns) WITH ORDINALITY x(value,ordinal); END IF;
        -- The repeated complete-column case also ensures generated ordering ignores incoming ordinal order.
        row_expression:=icao_rehearsal.row_text_expression('public',target::text,allowed,false);
        EXECUTE format('SELECT count(*) AS total,count(*) FILTER(WHERE %s IS DISTINCT FROM icao_rehearsal.project_row_legacy(to_jsonb(t),$1)::text OR md5(%s) IS DISTINCT FROM md5(icao_rehearsal.project_row_legacy(to_jsonb(t),$1)::text)) AS mismatches FROM %s t',row_expression,row_expression,target)
          INTO comparison USING allowed;
        IF comparison.mismatches<>0 THEN RAISE EXCEPTION 'full_type_canonical_mismatch % %',target,comparison.mismatches; END IF;
        checked:=checked+comparison.total;
      END LOOP;
    END LOOP;
  END LOOP;
  FOR allowed IN SELECT value FROM (VALUES
    (ARRAY[]::text[]),(ARRAY['id','id','j',NULL,'missing']),(ARRAY[NULL]::text[]),
    (ARRAY['飞行','b','aa','é','quote"slash\line','jdomain','raw_json']),
    (ARRAY['not_a_column']),(ARRAY['composite','js','ens','ndomain'])) tests(value)
  LOOP
    row_expression:=icao_rehearsal.row_text_expression('public','prototype_types',allowed,false);
    EXECUTE format('SELECT count(*) AS total,count(*) FILTER(WHERE %s IS DISTINCT FROM icao_rehearsal.project_row_legacy(to_jsonb(t),$1)::text OR md5(%s) IS DISTINCT FROM md5(icao_rehearsal.project_row_legacy(to_jsonb(t),$1)::text)) AS mismatches FROM prototype_types t',row_expression,row_expression)
      INTO comparison USING allowed;
    IF comparison.mismatches<>0 THEN RAISE EXCEPTION 'filtered_type_canonical_mismatch %',comparison.mismatches; END IF;
    checked:=checked+comparison.total;
  END LOOP;
  IF icao_rehearsal.row_text_expression('public','prototype_types',NULL,false) IS NOT NULL THEN RAISE EXCEPTION 'null_contract_mismatch';END IF;
  RAISE NOTICE 'canonical_type_equivalence_rows=%',checked;
END
$verify$;
CREATE TABLE prototype_random (id integer, j jsonb, "短" text, "long_key" jsonb);
INSERT INTO prototype_random
SELECT g,
  CASE g%7 WHEN 0 THEN NULL WHEN 1 THEN 'null'::jsonb WHEN 2 THEN to_jsonb(md5(g::text)||E'\n\\"é')
    WHEN 3 THEN to_jsonb(g::numeric/17) WHEN 4 THEN to_jsonb(g%2=0)
    WHEN 5 THEN jsonb_build_array(g,NULL,jsonb_build_object('b',g::numeric/19,'a',md5(g::text)))
    ELSE jsonb_build_object(md5(g::text),g,'z',jsonb_build_array(1.00,-0.0,NULL),'飞行',md5((g+1)::text)) END,
  CASE WHEN g%3=0 THEN NULL ELSE E'\n\r\t\\"'||md5(g::text) END,
  jsonb_build_object('n',(g::numeric/23)::numeric(18,7),'a',jsonb_build_array(g,NULL,'null'))
FROM generate_series(1,1024)g;
DO $random$
DECLARE allowed text[];expression text;mismatches bigint;checked bigint:=0;
BEGIN
 FOR allowed IN SELECT value FROM (VALUES
  (ARRAY['id','j','短','long_key']),(ARRAY['long_key','j','短','id']),
  (ARRAY['j','j',NULL]),(ARRAY[]::text[]),(ARRAY['短','missing'])) x(value)
 LOOP
  expression:=icao_rehearsal.row_text_expression('public','prototype_random',allowed,false);
  EXECUTE format('SELECT count(*) FILTER(WHERE %s IS DISTINCT FROM icao_rehearsal.project_row_legacy(to_jsonb(t),$1)::text OR md5(%s) IS DISTINCT FROM md5(icao_rehearsal.project_row_legacy(to_jsonb(t),$1)::text)) FROM prototype_random t',expression,expression)
   INTO mismatches USING allowed;
  IF mismatches<>0 THEN RAISE EXCEPTION 'random_json_canonical_mismatch %',mismatches;END IF;
  checked:=checked+1024;
 END LOOP;
 RAISE NOTICE 'canonical_random_equivalence_rows=%',checked;
END $random$;
`;
test('canonical text and MD5 match across typed, Unicode, NULL, empty and randomized JSON rows', () => {
  passes(psql(`${fixture}\n${beforeSql}\n${legacyProjection}\n${typeCases}`));
});

test('wide tables, dropped columns and quoted identifiers preserve native JSONB key order', () => {
  passes(psql(`${fixture}\n${beforeSql}\n${legacyProjection}
    DO $wide$
    DECLARE fields text; allowed text[]; expression text; mismatches bigint;
    BEGIN
      SELECT string_agg(format('%I integer','column_'||n),',') INTO fields FROM generate_series(1,150)n;
      EXECUTE 'CREATE TABLE wide_payload ('||fields||')';
      INSERT INTO wide_payload DEFAULT VALUES;
      ALTER TABLE wide_payload DROP COLUMN column_2;
      SELECT array_agg('column_'||n ORDER BY n DESC) INTO allowed FROM generate_series(1,150)n;
      expression:=icao_rehearsal.row_text_expression('public','wide_payload',allowed,false);
      EXECUTE format('SELECT count(*) FROM wide_payload t WHERE %s IS DISTINCT FROM icao_rehearsal.project_row_legacy(to_jsonb(t),$1)::text',expression)
        INTO mismatches USING allowed;
      IF mismatches<>0 THEN RAISE EXCEPTION 'wide_columns_mismatch';END IF;
      EXECUTE format('CREATE TABLE %I (%I text,%I jsonb)','quoted table','a' || chr(39) || '); SELECT 1;--','😃');
      EXECUTE format('INSERT INTO %I VALUES(%L,%L::jsonb)','quoted table','quote"value','{"x":1.00}');
      allowed:=ARRAY['a' || chr(39) || '); SELECT 1;--','😃'];
      expression:=icao_rehearsal.row_text_expression('public','quoted table',allowed,false);
      EXECUTE format('SELECT count(*) FROM %I t WHERE %s IS DISTINCT FROM icao_rehearsal.project_row_legacy(to_jsonb(t),$1)::text','quoted table',expression)
        INTO mismatches USING allowed;
      IF mismatches<>0 THEN RAISE EXCEPTION 'quoted_columns_mismatch';END IF;
    END $wide$;
  `));
});

test('missing relations and ambiguous approval context fail closed', () => {
  fails(psql(`${fixture}\n${beforeSql}
    SELECT icao_rehearsal.row_text_expression('public','missing_table',ARRAY['id'],false);
  `), /migration_fingerprint_relation_missing/u);
  fails(psql(`${fixture}\n${beforeSql}
    INSERT INTO icao_rehearsal.preservation_context(apply_0042,apply_0045,apply_0050) VALUES(false,false,false);
    SELECT icao_rehearsal.row_text_expression('public','commerce_products',ARRAY['id'],false);
  `), /query returned more than one row/u);
});

// This opt-in reproduces the known high-compression node-expansion workload.
// Every generation/query backend is independently bounded; never use live data.
function guardedPsql(sql) {
  return new Promise((resolve, reject) => {
    const child = spawn('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1',
      '-h', socket, '-p', String(port), '-U', 'postgres', '-d', 'postgres'],
    { env: { ...process.env, LC_ALL: 'C' } });
    let backendPid;
    let prefix = '';
    let stdout = '';
    let stderr = '';
    let peakRssKiB = 0;
    let limitTerminated = false;
    const terminateBackend = () => {
      if (backendPid) {
        try { process.kill(backendPid, 'SIGTERM'); } catch (error) {
          if (error.code !== 'ESRCH') throw error;
        }
      }
    };
    const timer = setInterval(() => {
      if (!backendPid || limitTerminated) return;
      const sample = spawnSync('ps', ['-o', 'rss=', '-p', String(backendPid)], { encoding: 'utf8' });
      const rss = Number(sample.stdout?.trim() || 0);
      peakRssKiB = Math.max(peakRssKiB, rss);
      if (rss >= 900_000) { limitTerminated = true; terminateBackend(); }
    }, 10);
    const timeout = setTimeout(() => { limitTerminated = true; terminateBackend(); child.kill('SIGTERM'); }, 35_000);
    child.stdout.on('data', chunk => {
      if (backendPid) { stdout += chunk.toString(); return; }
      prefix += chunk.toString();
      const newline = prefix.indexOf('\n');
      if (newline < 0) return;
      const value = prefix.slice(0, newline).trim();
      if (!/^\d+$/u.test(value)) { child.kill('SIGTERM'); return; }
      backendPid = Number(value);
      stdout += prefix.slice(newline + 1);
      child.stdin.end(`SET statement_timeout='30s'; SET jit=off; SET max_parallel_workers_per_gather=0;\n${sql}\n`);
    });
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.once('error', error => { clearInterval(timer); clearTimeout(timeout); reject(error); });
    child.once('close', status => {
      clearInterval(timer); clearTimeout(timeout);
      resolve({ status, stdout, stderr, peakRssKiB, limitTerminated });
    });
    child.stdin.write('SELECT pg_backend_pid();\n');
  });
}

test('large nested payload matches the independently established original digest within the RSS guard', {
  skip: process.env.ICAO_FINGERPRINT_LARGE_REGRESSION !== '1',
}, async context => {
  passes(psql(`${fixture}\n${beforeSql}`));
  const generation = await guardedPsql(`CREATE TABLE large_payload(id integer,payload jsonb);
    INSERT INTO large_payload SELECT 1,('[' || repeat('{"a":1,"b":[1,2,3],"c":"x"},',444443)
      || '{"a":1,"b":[1,2,3],"c":"x"}]')::jsonb;`);
  passes(generation); assert.equal(generation.limitTerminated, false);
  const expression = psql("SELECT icao_rehearsal.row_text_expression('public','large_payload',ARRAY['id','payload'],false)");
  passes(expression);
  const fingerprint = await guardedPsql(`SELECT count(*)||'|'||md5(string_agg(h,'' ORDER BY h))
    FROM (SELECT md5(${expression.stdout.trim()}) h FROM large_payload t) rows;`);
  passes(fingerprint); assert.equal(fingerprint.limitTerminated, false);
  assert.equal(fingerprint.stdout.trim(), '1|098097d5e987b8dcec15c5651ac84c7d');
  const version = psql('SHOW server_version'); passes(version);
  context.diagnostic(JSON.stringify({ postgres: version.stdout.trim(), canonicalPayloadBytes: 15_999_984,
    generationPeakRssKiB: generation.peakRssKiB, fingerprintPeakRssKiB: fingerprint.peakRssKiB }));
});
