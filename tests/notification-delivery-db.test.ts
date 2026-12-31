import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { randomUUID } from "node:crypto";

type Claim = { id: string; history_id: string; claim_token: string; attempts: number };
const userId = "11111111-1111-4111-8111-111111111111";
const fieldId = "22222222-2222-4222-8222-222222222222";

async function database() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, is_anonymous boolean not null default false);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
  `);
  const migrations = (await readdir("supabase/migrations")).filter((name) => name.endsWith(".sql")).sort();
  for (const migration of migrations) {
    await db.exec(await readFile(`supabase/migrations/${migration}`, "utf8"));
  }
  await db.query("insert into auth.users(id) values ($1)", [userId]);
  await db.query("insert into public.hay_fields(id,user_id,name) values ($1,$2,'Test Field')", [fieldId, userId]);
  await db.query(
    "insert into public.hay_alert_preferences(user_id,field_id,enabled,alert_types,delivery_channels) values ($1,$2,true,ARRAY['favorable_window_developing'],ARRAY['email'])",
    [userId, fieldId]
  );
  return db;
}

async function addHistory(db: PGlite) {
  const event = randomUUID();
  const run = await db.query<{ id: string }>(
    "insert into public.hay_alert_evaluation_runs(user_id,field_id) values ($1,$2) returning id",
    [userId, fieldId]
  );
  await db.query(
    `select public.hay_complete_alert_evaluation($1,$2,$3,now(),'fixture','{}'::jsonb,'{}'::jsonb,null,'{}'::uuid[],$4::jsonb)`,
    [run.rows[0].id, userId, fieldId, JSON.stringify([{
      alertType: "favorable_window_developing", eventIdentifier: event, conditions: {}, notify: true
    }])]
  );
  const result = await db.query<{ id: string }>(
    "select id from public.hay_alert_history where event_identifier = $1", [event]
  );
  return result.rows[0].id;
}

async function claim(db: PGlite): Promise<Claim | undefined> {
  return (await db.query<Claim>("select * from public.hay_claim_email_delivery()")).rows[0];
}

async function finish(db: PGlite, item: Claim, status: string, messageId: string | null = null) {
  await db.query("select public.hay_finish_email_delivery($1, $2, $3, $4, $5, $6::jsonb)",
    [item.id, item.claim_token, status, status === "sent" ? null : "test_failure", messageId, "{}"]);
}

test("migration claims once, fences workers, and records only provider-accepted sends", async () => {
  const db = await database();
  try {
    const historyId = await addHistory(db);
    const [first, second] = await Promise.all([claim(db), claim(db)]);
    const item = first ?? second;
    assert.ok(item);
    assert.equal([first, second].filter(Boolean).length, 1);
    assert.equal(item.history_id, historyId);
    await assert.rejects(() => db.query(
      "select public.hay_finish_email_delivery($1, $2, 'sent', null, 'id', null)",
      [item.id, item.claim_token]
    ), /EMAIL_SUBMISSION_NOT_STARTED/);
    await db.query("select public.hay_begin_email_submission($1, $2, $3::jsonb)",
      [item.id, item.claim_token, '{"to":["one@example.invalid"]}']);
    await finish(db, item, "sent", "provider-123");
    const state = await db.query<{ delivery_status: string; provider_message_id: string }>(
      "select delivery_status, provider_message_id from public.hay_alert_history where id=$1", [historyId]
    );
    assert.deepEqual(state.rows[0], { delivery_status: "sent", provider_message_id: "provider-123" });
    assert.equal(await claim(db), undefined);
    await assert.rejects(() => finish(db, item, "sent", "provider-123"), /EMAIL_CLAIM_UNAVAILABLE/);
    const privileges = await db.query<{ anon: boolean; authenticated: boolean; service: boolean }>(
      "select has_function_privilege('anon','public.hay_claim_email_delivery()','execute') as anon, has_function_privilege('authenticated','public.hay_claim_email_delivery()','execute') as authenticated, has_function_privilege('service_role','public.hay_claim_email_delivery()','execute') as service"
    );
    assert.deepEqual(privileges.rows[0], { anon: false, authenticated: false, service: true });
  } finally {
    await db.close();
  }
});

test("retry limit and lease recovery never retry an ambiguous submission", async () => {
  const db = await database();
  try {
    const id = await addHistory(db);
    let item = await claim(db);
    assert.ok(item);
    await db.query("update public.hay_notification_deliveries set lease_expires_at = now() - interval '1 second' where id=$1", [item.id]);
    item = await claim(db);
    assert.ok(item);
    assert.equal(item.attempts, 2);
    await db.query("select public.hay_begin_email_submission($1, $2, '{}'::jsonb)", [item.id, item.claim_token]);
    await db.query("update public.hay_notification_deliveries set lease_expires_at = now() - interval '1 second' where id=$1", [item.id]);
    assert.equal(await claim(db), undefined);
    const uncertain = await db.query<{ status: string; delivery_status: string }>(
      "select d.status, h.delivery_status from public.hay_notification_deliveries d join public.hay_alert_history h on h.id=d.history_id where h.id=$1", [id]
    );
    assert.deepEqual(uncertain.rows[0], { status: "uncertain", delivery_status: "failed" });

    await addHistory(db);
    for (let attempt = 1; attempt <= 4; attempt++) {
      const current = await claim(db);
      assert.ok(current);
      assert.equal(current.attempts, attempt);
      const begun = await db.query<{ payload: { subject: string } }>(
        "select public.hay_begin_email_submission($1,$2,$3::jsonb) as payload",
        [current.id, current.claim_token, JSON.stringify({ subject: `attempt-${attempt}` })]
      );
      assert.equal(begun.rows[0].payload.subject, "attempt-1");
      await finish(db, current, "retry_eligible");
      await db.query("update public.hay_notification_deliveries set next_attempt_at=now() - interval '1 second' where id=$1", [current.id]);
    }
    assert.equal(await claim(db), undefined);
    const terminal = await db.query<{ status: string; attempts: number }>(
      "select status, attempts from public.hay_notification_deliveries where status='permanently_failed'"
    );
    assert.deepEqual(terminal.rows[0], { status: "permanently_failed", attempts: 4 });
  } finally {
    await db.close();
  }
});

test("scheduled claims recover leases and atomically fence P05 completion", async () => {
  const db = await database();
  try {
    const guest = randomUUID();
    const guestField = randomUUID();
    await db.query("insert into auth.users(id,is_anonymous) values ($1,true)", [guest]);
    await db.query("insert into public.hay_fields(id,user_id,name) values ($1,$2,'Guest')", [guestField, guest]);
    await db.query(
      "insert into public.hay_alert_preferences(user_id,field_id,enabled) values ($1,$2,true)",
      [guest, guestField]
    );
    const prepared = await db.query<{ count: number }>("select public.hay_prepare_evaluation_schedules(100) as count");
    assert.equal(prepared.rows[0].count, 1);
    type Schedule = { id: string; claim_token: string; interval_minutes: number };
    const [first, second] = await Promise.all([
      db.query<Schedule>("select * from public.hay_claim_due_evaluation()"),
      db.query<Schedule>("select * from public.hay_claim_due_evaluation()")
    ]);
    assert.equal(first.rows.length + second.rows.length, 1);
    const old = first.rows[0] ?? second.rows[0];
    assert.equal(old.interval_minutes, 1440);
    await db.query("update public.hay_evaluation_schedules set claim_expires_at=now()-interval '1 second' where id=$1", [old.id]);
    const replacement = (await db.query<Schedule>("select * from public.hay_claim_due_evaluation()")).rows[0];
    assert.ok(replacement);
    assert.notEqual(replacement.claim_token, old.claim_token);
    await assert.rejects(() => db.query(
      "select public.hay_finish_scheduled_evaluation($1,$2,'failed',null,null)",
      [old.id, old.claim_token]
    ), /SCHEDULE_CLAIM_UNAVAILABLE/);

    const run = (await db.query<{ id: string }>(
      "insert into public.hay_alert_evaluation_runs(user_id,field_id) values ($1,$2) returning id",
      [userId, fieldId]
    )).rows[0].id;
    const event = JSON.stringify([{
      alertType: "favorable_window_developing", eventIdentifier: randomUUID(), conditions: {}, notify: true
    }]);
    const complete = (token: string) => db.query<{ result: { notificationCount: number } }>(
      `select public.hay_complete_scheduled_alert_evaluation(
        $1,$2,null,false,null,$3,$4,$5,now(),'fixture','{}','{}',null,'{}'::uuid[],$6::jsonb
      ) as result`,
      [old.id, token, run, userId, fieldId, event]
    );
    await assert.rejects(() => complete(old.claim_token), /SCHEDULE_CLAIM_UNAVAILABLE/);
    const result = await complete(replacement.claim_token);
    assert.equal(result.rows[0].result.notificationCount, 1);
    const saved = await db.query<{ status: string; scheduled: boolean; notifications: number }>(
      `select s.last_processing_status as status,
        s.next_evaluation_at >= now()+interval '23 hours 59 minutes' as scheduled,
        (select count(*)::integer from public.hay_alert_history where user_id=$1) as notifications
       from public.hay_evaluation_schedules s where s.id=$2`, [userId, old.id]
    );
    assert.deepEqual(saved.rows[0], { status: "completed", scheduled: true, notifications: 1 });
    await assert.rejects(() => complete(replacement.claim_token), /SCHEDULE_CLAIM_UNAVAILABLE/);
    const excess = randomUUID();
    await db.query("insert into public.hay_fields(id,user_id,name,created_at) values ($1,$2,'Excess',now()+interval '1 second')", [excess, userId]);
    await db.query("insert into public.hay_evaluation_schedules(user_id,field_id,enabled,interval_minutes,next_evaluation_at) values ($1,$2,false,1440,now())", [userId, excess]);
    assert.equal((await db.query("select * from public.hay_claim_due_evaluation()")).rows.length, 0);
    await db.query("update public.hay_evaluation_schedules set enabled=true where field_id=$1", [excess]);
    const excessClaim = (await db.query<Schedule>("select * from public.hay_claim_due_evaluation()")).rows[0];
    const excessRun = (await db.query<{ id: string }>(
      "insert into public.hay_alert_evaluation_runs(user_id,field_id) values ($1,$2) returning id", [userId, excess]
    )).rows[0].id;
    await assert.rejects(() => db.query(
      `select public.hay_complete_scheduled_alert_evaluation(
        $1,$2,null,false,null,$3,$4,$5,now(),'fixture','{}','{}',null,'{}'::uuid[],'[]'
      )`, [excessClaim.id, excessClaim.claim_token, excessRun, userId, excess]
    ), /SCHEDULE_FIELD_INELIGIBLE/);
    const privileges = await db.query<{ anon: boolean; service: boolean }>(
      "select has_function_privilege('anon','public.hay_claim_due_evaluation()','execute') as anon, has_function_privilege('service_role','public.hay_claim_due_evaluation()','execute') as service"
    );
    assert.deepEqual(privileges.rows[0], { anon: false, service: true });
  } finally {
    await db.close();
  }
});

test("scheduled completion rejects changed entitlement and locked or archived fields", async () => {
  const db = await database();
  try {
    await db.query("insert into public.hay_subscriptions(user_id,status,current_period_end,last_synced_at) values ($1,'active',now()+interval '1 day',now())", [userId]);
    await db.query("select public.hay_prepare_evaluation_schedules(100)");
    await db.query("update public.hay_evaluation_schedules set interval_minutes=360 where user_id=$1", [userId]);
    const claim = (await db.query<{ id: string; claim_token: string }>("select * from public.hay_claim_due_evaluation()")).rows[0];
    const version = (await db.query<{ updated_at: string }>("select updated_at from public.hay_subscriptions where user_id=$1", [userId])).rows[0].updated_at;
    const run = (await db.query<{ id: string }>("insert into public.hay_alert_evaluation_runs(user_id,field_id) values ($1,$2) returning id", [userId, fieldId])).rows[0].id;
    const complete = (snapshot: string) => db.query(
      `select public.hay_complete_scheduled_alert_evaluation($1,$2,$3,true,now()+interval '1 day',$4,$5,$6,now(),'fixture','{}','{}',null,'{}'::uuid[],'[]')`,
      [claim.id, claim.claim_token, snapshot, run, userId, fieldId]
    );
    await assert.rejects(() => complete("2000-01-01T00:00:00Z"), /SCHEDULE_ENTITLEMENT_CHANGED/);
    await db.query("update public.hay_evaluation_schedules set billing_disabled=true,enabled=false where id=$1", [claim.id]);
    await assert.rejects(() => complete(version), /SCHEDULE_CLAIM_UNAVAILABLE/);
    await db.query("update public.hay_evaluation_schedules set billing_disabled=false,enabled=true where id=$1", [claim.id]);
    await db.query("update public.hay_fields set archived_at=now() where id=$1", [fieldId]);
    await assert.rejects(() => complete(version), /SCHEDULE_FIELD_INELIGIBLE/);
    const history = await db.query<{ count: number }>("select count(*)::integer as count from public.hay_alert_history");
    assert.equal(history.rows[0].count, 0);
    await db.query("update public.hay_fields set archived_at=null where id=$1", [fieldId]);
    await complete(version);
    const cadence = await db.query<{ scheduled: boolean }>(
      "select next_evaluation_at >= now()+interval '5 hours 59 minutes' as scheduled from public.hay_evaluation_schedules where id=$1",
      [claim.id]
    );
    assert.equal(cadence.rows[0].scheduled, true);
    await db.query("update public.hay_evaluation_schedules set next_evaluation_at=now()-interval '1 second' where id=$1", [claim.id]);
    const retry = (await db.query<{ id: string; claim_token: string }>("select * from public.hay_claim_due_evaluation()")).rows[0];
    await db.query("select public.hay_finish_scheduled_evaluation($1,$2,'failed','FORECAST_FAILED',null)", [retry.id, retry.claim_token]);
    const failed = await db.query<{ status: string; retry_due: boolean }>(
      "select last_processing_status as status, next_evaluation_at >= now()+interval '5 hours 59 minutes' as retry_due from public.hay_evaluation_schedules where id=$1",
      [claim.id]
    );
    assert.deepEqual(failed.rows[0], { status: "failed", retry_due: true });
  } finally {
    await db.close();
  }
});
