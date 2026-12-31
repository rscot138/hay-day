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
    create table auth.users (id uuid primary key);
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
