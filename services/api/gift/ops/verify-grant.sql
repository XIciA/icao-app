-- Disposable, socket-only rehearsal database. Never run on a live account.
BEGIN;
DO $$ BEGIN
 IF inet_server_addr() IS NOT NULL OR current_setting('data_directory') <> '/scratch/db'
 THEN RAISE EXCEPTION 'requires isolated rehearsal'; END IF;
END $$;
SET LOCAL ROLE icao_gift;
DO $$
DECLARE subject uuid; previous timestamptz; duration smallint;
BEGIN
 SELECT account,expires,days INTO STRICT subject,previous,duration
 FROM gift.monitor JOIN gift.balance USING(account) JOIN gift.members USING(account)
 WHERE campaign='christmas' AND state='unused' AND NOT paused ORDER BY expires DESC NULLS LAST LIMIT 1;
 UPDATE gift.coupons SET due_at=now(),requested_by='rehearsal' WHERE account=subject AND campaign='christmas';
 IF NOT gift.fulfil(subject) THEN RAISE EXCEPTION 'missing credit'; END IF;
 IF gift.fulfil(subject) THEN RAISE EXCEPTION 'duplicate credit'; END IF;
 IF NOT EXISTS (SELECT FROM gift.monitor JOIN gift.balance USING(account) WHERE account=subject AND campaign='christmas'
       AND credited=duration AND state='used'
       AND expires=greatest(previous,redeemed)+duration*interval '24 hours')
 THEN RAISE EXCEPTION 'wrong duration'; END IF;
 SELECT expires INTO STRICT previous FROM gift.balance WHERE account=subject;
 INSERT INTO gift.coupons(campaign,account,code,channel,days)
 VALUES('newyear',subject,'rehearsal-'||gen_random_uuid(),'direct',7);
 UPDATE gift.coupons SET due_at=now(),requested_by='rehearsal' WHERE account=subject AND campaign='newyear';
 IF NOT gift.fulfil(subject,'newyear') THEN RAISE EXCEPTION 'missing new year credit'; END IF;
 IF gift.fulfil(subject,'newyear') OR gift.fulfil(subject) THEN RAISE EXCEPTION 'duplicate credit'; END IF;
 IF NOT EXISTS (SELECT FROM gift.monitor JOIN gift.balance USING(account) WHERE account=subject AND campaign='newyear'
       AND credited=7 AND state='used' AND expires=previous+interval '168 hours')
    OR NOT EXISTS (SELECT FROM gift.monitor WHERE account=subject AND campaign='christmas' AND credited=duration)
 THEN RAISE EXCEPTION 'campaign balances mismatch'; END IF;
END $$;
ROLLBACK;
SELECT count(*) AS credits_after_rollback FROM gift.credits;
