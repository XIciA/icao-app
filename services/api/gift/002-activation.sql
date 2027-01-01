-- Applied after 001. No direct commerce writes are granted to the HTTP role.
BEGIN;
SET LOCAL lock_timeout='4s';
ALTER TABLE gift.coupons
 ADD COLUMN IF NOT EXISTS due_at timestamptz,
 ADD COLUMN IF NOT EXISTS requested_by text,
 ADD COLUMN IF NOT EXISTS voided_at timestamptz,
 ADD COLUMN IF NOT EXISTS credited smallint NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS attempts int NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS retry_at timestamptz,
 ADD COLUMN IF NOT EXISTS review boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS problem text;
DO $$ BEGIN
 IF EXISTS (SELECT FROM gift.coupons WHERE redeemed IS NOT NULL AND credited=0) THEN
  RAISE EXCEPTION 'manual redemption requires reconciliation before enabling gift';
 END IF;
 IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='gift.coupons'::regclass AND conname='gift_credit_bounds') THEN
  ALTER TABLE gift.coupons ADD CONSTRAINT gift_credit_bounds CHECK (
   credited BETWEEN 0 AND days AND credited%10=0 AND (credited>0)=(redeemed IS NOT NULL)
   AND (due_at IS NULL)=(requested_by IS NULL)
   AND (voided_at IS NULL OR (credited=0 AND due_at IS NULL))
   AND (due_at IS NULL OR due_at<'2028-01-01 00:00+08'::timestamptz));
 END IF;
END $$;
CREATE INDEX IF NOT EXISTS gift_due ON gift.coupons(due_at) WHERE due_at IS NOT NULL;
ALTER TABLE gift.history DROP CONSTRAINT IF EXISTS history_action_check;
ALTER TABLE gift.history ADD CONSTRAINT history_action_check CHECK(action IN
 ('redeem','undo','request','schedule','cancel','adjust','void','restore','retry','failed','invite','credit','extend','review','resolve'));
ALTER TABLE gift.history ADD COLUMN IF NOT EXISTS due_at timestamptz;
ALTER TABLE gift.history ADD COLUMN IF NOT EXISTS added smallint;
CREATE TABLE IF NOT EXISTS gift.credits (
 account uuid REFERENCES gift.coupons(account), total smallint NOT NULL CHECK(total IN (10,20,30)),
 amount smallint NOT NULL CHECK(amount IN (10,20,30)), adjustment uuid NOT NULL UNIQUE,
 created timestamptz NOT NULL, PRIMARY KEY(account,total)
);
-- Existing rows and previously issued tickets belong to Christmas. Take the
-- table locks in one transaction before replacing the single-account keys.
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid='gift.coupons'::regclass AND attname='campaign' AND NOT attisdropped) THEN
  ALTER TABLE gift.coupons ADD COLUMN campaign text NOT NULL DEFAULT 'christmas';
  ALTER TABLE gift.referrals ADD COLUMN campaign text NOT NULL DEFAULT 'christmas' CHECK(campaign='christmas'),
    DROP CONSTRAINT referrals_inviter_fkey;
  ALTER TABLE gift.history ADD COLUMN campaign text NOT NULL DEFAULT 'christmas',
    DROP CONSTRAINT history_account_fkey, DROP CONSTRAINT history_account_revision_key,
    ADD UNIQUE(campaign,account,revision);
  ALTER TABLE gift.credits ADD COLUMN campaign text NOT NULL DEFAULT 'christmas',
    DROP CONSTRAINT credits_account_fkey, DROP CONSTRAINT credits_pkey,
    DROP CONSTRAINT credits_total_check, DROP CONSTRAINT credits_amount_check,
    ADD PRIMARY KEY(campaign,account,total),
    ADD CHECK((campaign='christmas' AND total IN (10,20,30) AND amount IN (10,20,30))
      OR (campaign='newyear' AND total=7 AND amount=7));
  ALTER TABLE gift.coupons DROP CONSTRAINT coupons_pkey, DROP CONSTRAINT coupons_days_check,
    DROP CONSTRAINT gift_credit_bounds,
    ADD PRIMARY KEY(campaign,account),
    ADD CONSTRAINT gift_credit_bounds CHECK (
      ((campaign='christmas' AND days IN (10,20,30) AND credited%10=0)
       OR (campaign='newyear' AND days=7 AND credited IN (0,7)))
      AND credited BETWEEN 0 AND days AND (credited>0)=(redeemed IS NOT NULL)
      AND (due_at IS NULL)=(requested_by IS NULL)
      AND (voided_at IS NULL OR (credited=0 AND due_at IS NULL))
      AND (due_at IS NULL OR due_at<'2028-01-01 00:00+08'::timestamptz));
  ALTER TABLE gift.referrals ADD FOREIGN KEY(campaign,inviter) REFERENCES gift.coupons(campaign,account);
  ALTER TABLE gift.history ADD FOREIGN KEY(campaign,account) REFERENCES gift.coupons(campaign,account);
  ALTER TABLE gift.credits ADD FOREIGN KEY(campaign,account) REFERENCES gift.coupons(campaign,account);
  ALTER TABLE gift.visits ADD COLUMN campaign text NOT NULL DEFAULT 'christmas' CHECK(campaign IN ('christmas','newyear')),
    DROP CONSTRAINT visits_pkey, ADD PRIMARY KEY(campaign,visitor);
  ALTER TABLE gift.challenges ADD COLUMN campaign text NOT NULL DEFAULT 'christmas';
 END IF;
END $$;
REVOKE ALL ON gift.credits FROM PUBLIC,anon,authenticated,icao_gift;
REVOKE INSERT,UPDATE ON gift.coupons FROM icao_gift;
GRANT INSERT(account,code,channel,campaign,days),UPDATE(days,revision,due_at,requested_by,voided_at,attempts,retry_at,problem,review) ON gift.coupons TO icao_gift;

-- The application reads the same active segments as AiAllowanceService.
-- Only expose membership timing for accounts holding a coupon.
CREATE OR REPLACE VIEW gift.balance WITH (security_barrier=true) AS
 SELECT c.account, tail.expires, coalesce(last.action='ops.entitlement.pause',false) AS paused
 FROM (SELECT DISTINCT account FROM gift.coupons) c
 LEFT JOIN LATERAL (
   SELECT max(s.ends_at) AS expires FROM public.membership_entitlement_segments s
   WHERE s.account_id=c.account AND s.status='active' AND s.environment=
     CASE WHEN current_database()='postgres' THEN 'production' ELSE 'sandbox' END
 ) tail ON true
 LEFT JOIN LATERAL (
   SELECT e.action FROM public.ops_audit_events e WHERE e.target_type='account' AND e.target_id=c.account::text
    AND e.action IN ('ops.entitlement.pause','ops.entitlement.resume')
    AND e.metadata->>'environment'=CASE WHEN current_database()='postgres' THEN 'production' ELSE 'sandbox' END
    ORDER BY e.sequence DESC LIMIT 1
 ) last ON true;
REVOKE ALL ON gift.balance FROM PUBLIC,anon,authenticated;
GRANT SELECT ON gift.balance TO icao_gift;

-- Each grant needs a permanent ops actor and session FK. Use a disabled, non-interactive
-- ledger identity with no credential. Epoch denotes "never authenticated". The session
-- is born revoked and cannot authenticate; no existing staff identity is impersonated.
CREATE TABLE IF NOT EXISTS gift.issuer (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), actor uuid NOT NULL, trace uuid NOT NULL
);
REVOKE ALL ON gift.issuer FROM PUBLIC,anon,authenticated,icao_gift;
DO $$
DECLARE aid uuid; sid uuid;
BEGIN
 IF NOT EXISTS (SELECT FROM gift.issuer) THEN
  INSERT INTO public.ops_staff_accounts(email,role,password_hash,totp_secret_ciphertext,totp_secret_iv,totp_secret_tag,
    totp_confirmed_at,disabled_at) VALUES('gift-2026@system.invalid','support','!','!','!','!','epoch',now()) RETURNING id INTO aid;
  INSERT INTO public.ops_staff_sessions(staff_id,token_hash,device_name,totp_verified_at,expires_at,revoked_at,created_at)
   VALUES(aid,'!gift-ledger-'||gen_random_uuid(),'Gift 2026 · 系统记账（不可登录）','epoch','1970-01-01 00:00:01+00','epoch','epoch') RETURNING id INTO sid;
  INSERT INTO gift.issuer(actor,trace) VALUES(aid,sid);
 END IF;
END $$;

-- Append only the new tail. Grant sources also survive the standard rebuild on
-- refund, purchase or resume. While paused, only the durable source is booked.
CREATE OR REPLACE FUNCTION gift.fulfil(target uuid, event_key text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
 c gift.coupons%rowtype; issuer gift.issuer%rowtype; balance gift.balance%rowtype;
 env text; amount int; stamp timestamptz; starts timestamptz; finishes timestamptz;
 preview uuid; grant_id uuid; description text; payload jsonb;
BEGIN
 IF current_database() NOT IN ('postgres','icao_testing') THEN RAISE EXCEPTION 'wrong_database'; END IF;
 env:=CASE WHEN current_database()='postgres' THEN 'production' ELSE 'sandbox' END;
 SELECT * INTO STRICT c FROM gift.coupons WHERE account=target AND campaign=event_key FOR UPDATE;
 IF c.due_at IS NULL OR c.due_at<'2026-12-24 16:44+08'::timestamptz OR c.due_at>clock_timestamp() OR c.voided_at IS NOT NULL OR c.days<=c.credited THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('account:'||target::text,0));
 IF NOT EXISTS(SELECT FROM gift.members WHERE account=target) THEN RAISE EXCEPTION 'account_unavailable' USING ERRCODE='P4404'; END IF;
 SELECT * INTO STRICT issuer FROM gift.issuer;
 IF NOT EXISTS(SELECT FROM public.ops_staff_accounts a JOIN public.ops_staff_sessions s ON s.staff_id=a.id
     WHERE a.id=issuer.actor AND s.id=issuer.trace AND a.disabled_at IS NOT NULL AND s.revoked_at IS NOT NULL)
   THEN RAISE EXCEPTION 'invalid_issuer'; END IF;
 IF (SELECT coalesce(sum(cr.amount),0) FROM gift.credits cr WHERE cr.account=target AND cr.campaign=event_key)<>c.credited
   THEN RAISE EXCEPTION 'inconsistent_credit'; END IF;
 SELECT * INTO STRICT balance FROM gift.balance WHERE account=target;
 stamp:=date_trunc('milliseconds',clock_timestamp());
 amount:=c.days-c.credited;
 starts:=greatest(stamp,balance.expires);
 finishes:=starts+amount*interval '24 hours';
 description:=CASE WHEN event_key='newyear' THEN '元旦会员券 2027 · ' ELSE '圣诞会员券 2026 · ' END||CASE WHEN c.credited=0 THEN '兑换' ELSE '追加' END||amount||'天';
 payload:=jsonb_build_object('source',CASE WHEN event_key='newyear' THEN 'gift-2027' ELSE 'gift-2026' END,'campaign',event_key,'environment',env,'membershipDays',amount,'aiPoints',0,
    'accountId',target,'giftRevision',c.revision,'requestedBy',c.requested_by,'paused',balance.paused);
 INSERT INTO public.ops_change_previews(staff_id,session_id,change_type,target_account_id,request_payload,before_state,
    after_state,confirmation_hash,expires_at,executed_at,created_at)
   VALUES(issuer.actor,issuer.trace,'grant_review_entitlement',target,payload,
    jsonb_build_object('expiresAt',balance.expires,'giftDays',c.credited),
    jsonb_build_object('expiresAt',CASE WHEN NOT balance.paused THEN finishes END,'giftDays',c.days),
    '!gift-'||gen_random_uuid(),stamp+interval '1 second',stamp,stamp) RETURNING id INTO preview;
 INSERT INTO public.ops_entitlement_adjustments(preview_id,staff_id,account_id,environment,reason,membership_days,ai_points,applied_at,created_at)
   VALUES(preview,issuer.actor,target,env,description,amount,0,stamp,stamp) RETURNING id INTO grant_id;
 IF NOT balance.paused THEN
   INSERT INTO public.membership_entitlement_segments(environment,account_id,ops_adjustment_id,revision,starts_at,ends_at,status,created_at)
   VALUES(env,target,grant_id,1,starts,finishes,'active',stamp);
 END IF;
 INSERT INTO public.ops_audit_events(request_id,actor_staff_id,actor_role,action,target_type,target_id,reason,metadata,created_at)
   VALUES('gift:'||grant_id,issuer.actor,'support','gift.entitlement.grant','account',target::text,description,
    payload||jsonb_build_object('adjustmentId',grant_id),stamp);
 INSERT INTO gift.credits(campaign,account,total,amount,adjustment,created) VALUES(event_key,target,c.days,amount,grant_id,stamp);
 UPDATE gift.coupons SET redeemed=coalesce(redeemed,stamp),operator=coalesce(operator,requested_by),
   credited=days,due_at=null,requested_by=null,attempts=0,retry_at=null,problem=null,revision=revision+1 WHERE account=target AND campaign=event_key;
 INSERT INTO gift.history(campaign,account,actor,action,reason,at,days,revision,due_at,added)
   VALUES(event_key,target,c.requested_by,CASE WHEN c.credited=0 THEN 'credit' ELSE 'extend' END,description,stamp,c.days,c.revision+1,c.due_at,amount);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION gift.fulfil(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION gift.fulfil(uuid,text) TO icao_gift;
-- Old callers may only fulfil a Christmas ticket.
CREATE OR REPLACE FUNCTION gift.fulfil(target uuid) RETURNS boolean
LANGUAGE sql SET search_path=pg_catalog,pg_temp AS $$ SELECT gift.fulfil(target,'christmas') $$;
REVOKE ALL ON FUNCTION gift.fulfil(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION gift.fulfil(uuid) TO icao_gift;
CREATE OR REPLACE VIEW gift.monitor WITH (security_barrier=true) AS
 SELECT c.account,c.code,c.issued,c.channel,c.days,c.redeemed,c.operator,c.revision,c.due_at,
 c.requested_by,c.voided_at,c.credited,c.attempts,c.retry_at,c.review,c.problem,CASE WHEN c.voided_at IS NOT NULL THEN 'void'
 WHEN c.problem IS NOT NULL THEN 'failed'
 WHEN c.due_at>now() THEN 'scheduled'
 WHEN c.due_at IS NOT NULL THEN 'processing'
 WHEN c.redeemed IS NOT NULL THEN 'used'
 WHEN now()>='2028-01-01 00:00+08'::timestamptz THEN 'expired'
 ELSE 'unused' END AS state,c.campaign
 FROM gift.coupons c;
REVOKE ALL ON gift.monitor FROM PUBLIC,anon,authenticated;
GRANT SELECT ON gift.monitor TO icao_gift;
COMMIT;
