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
 WHERE state='unused' AND NOT paused ORDER BY expires DESC NULLS LAST LIMIT 1;
 UPDATE gift.coupons SET due_at=now(),requested_by='rehearsal' WHERE account=subject;
 IF NOT gift.fulfil(subject) THEN RAISE EXCEPTION 'missing credit'; END IF;
 IF gift.fulfil(subject) THEN RAISE EXCEPTION 'duplicate credit'; END IF;
 IF NOT EXISTS (SELECT FROM gift.monitor JOIN gift.balance USING(account) WHERE account=subject
       AND credited=duration AND state='used'
       AND expires=greatest(previous,redeemed)+duration*interval '24 hours')
 THEN RAISE EXCEPTION 'wrong duration'; END IF;
END $$;
ROLLBACK;
SELECT count(*) AS credits_after_rollback FROM gift.credits;
