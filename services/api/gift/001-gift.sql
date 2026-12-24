-- Run as database owner. Gift runtime has no entitlement, payment, or user creation privileges.
BEGIN;
SET LOCAL lock_timeout = '4s';
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='icao_gift') THEN
    CREATE ROLE icao_gift NOINHERIT NOLOGIN;
  END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS gift;
REVOKE ALL ON SCHEMA gift FROM PUBLIC;
GRANT USAGE ON SCHEMA gift, public TO icao_gift;
CREATE OR REPLACE VIEW gift.members WITH (security_barrier=true) AS
 SELECT a.id AS account, i.auth_user_id, a.created_at AS registered, a.sessions_revoked_at AS revoked,
   right(u.phone,11) phone, left(coalesce(d.payload->>'displayName',''),64) AS name,
   coalesce(
     i.created_at BETWEEN a.created_at - interval '1 minute' AND a.created_at + interval '1 minute'
     AND NOT EXISTS (SELECT FROM public.account_identities earlier WHERE earlier.account_id=a.id
       AND earlier.provider <> 'phone' AND earlier.created_at<=i.created_at), false) AS first_phone
 FROM public.accounts a JOIN public.account_identities i ON a.id=i.account_id AND i.provider='phone'
 JOIN auth.users u ON u.id=i.auth_user_id AND u.phone_confirmed_at IS NOT NULL
 LEFT JOIN public.user_documents d ON d.user_id=a.id AND d.document_key='account_profile'
 WHERE a.status='active' AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<now())
   AND u.phone ~ '^[+]?861[3-9][0-9]{9}$';
GRANT SELECT ON gift.members TO icao_gift;
GRANT SELECT, INSERT, UPDATE ON public.phone_otp_intents TO icao_gift;
GRANT USAGE ON SEQUENCE public.phone_otp_intents_dispatch_sequence_seq TO icao_gift;
GRANT UPDATE(status), SELECT (otp_intent_id,status,submission_started_at) ON public.sms_delivery_attempts TO icao_gift;
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='public' AND tablename='phone_otp_intents' AND policyname='gift_existing_otp') THEN
   CREATE POLICY gift_existing_otp ON public.phone_otp_intents TO icao_gift USING (true) WITH CHECK (true);
   CREATE POLICY gift_delivery_read ON public.sms_delivery_attempts FOR SELECT TO icao_gift USING (true);
 END IF;
END $$;
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='public' AND tablename='sms_delivery_attempts' AND policyname='gift_delivery_lock') THEN
   CREATE POLICY gift_delivery_lock ON public.sms_delivery_attempts FOR UPDATE TO icao_gift USING (true) WITH CHECK (false);
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS gift.coupons (
 account uuid PRIMARY KEY, code text NOT NULL UNIQUE,
 issued timestamptz NOT NULL DEFAULT now(), channel text NOT NULL,
 days smallint NOT NULL DEFAULT 10 CHECK(days IN (10,20,30)),
 redeemed timestamptz, operator text, revision integer NOT NULL DEFAULT 0,
 CHECK ((redeemed IS NULL)=(operator IS NULL))
);
CREATE TABLE IF NOT EXISTS gift.referrals (
 friend uuid PRIMARY KEY, inviter uuid NOT NULL REFERENCES gift.coupons(account),
 phone_key text UNIQUE NOT NULL, masked text NOT NULL, at timestamptz NOT NULL DEFAULT now(),
 slot smallint NOT NULL CHECK(slot IN (1,2)), UNIQUE(inviter,slot), CHECK (friend<>inviter)
);
CREATE TABLE IF NOT EXISTS gift.history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, account uuid NOT NULL REFERENCES gift.coupons(account),
 actor text NOT NULL, action text NOT NULL CHECK(action IN ('redeem','undo')), reason text NOT NULL,
 at timestamptz NOT NULL DEFAULT now(), days smallint NOT NULL, revision int NOT NULL,
 UNIQUE(account,revision)
);
CREATE TABLE IF NOT EXISTS gift.visits (
 visitor uuid PRIMARY KEY, channel text NOT NULL, seen timestamptz NOT NULL DEFAULT now(),
 web_at timestamptz, downloaded timestamptz, linked uuid, linked_at timestamptz
);
CREATE TABLE IF NOT EXISTS gift.sessions (
 digest text PRIMARY KEY, account uuid NOT NULL, principal uuid NOT NULL,
 created timestamptz NOT NULL DEFAULT now(), expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS gift.challenges (
 id uuid PRIMARY KEY, principal uuid NOT NULL, expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS gift.limits (bucket text PRIMARY KEY, expiry timestamptz NOT NULL, hits integer NOT NULL);
CREATE INDEX IF NOT EXISTS gift_issued ON gift.coupons(issued DESC);
CREATE INDEX IF NOT EXISTS gift_seen ON gift.visits(seen);
CREATE INDEX IF NOT EXISTS gift_expiry ON gift.limits(expiry);
REVOKE ALL ON ALL TABLES IN SCHEMA gift FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON gift.history, gift.referrals TO icao_gift;
GRANT SELECT, INSERT, UPDATE ON gift.coupons, gift.visits TO icao_gift;
GRANT SELECT, INSERT, UPDATE, DELETE ON gift.sessions, gift.challenges, gift.limits TO icao_gift;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA gift TO icao_gift;
COMMIT;
