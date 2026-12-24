const { PGlite } = require("@electric-sql/pglite");
const assert = require("node:assert/strict");
(async () => {
  const db = new PGlite();
  const user = "11111111-1111-4111-a111-111111111111",
    other = "22222222-2222-4222-a222-222222222222";
  await db.exec(`create role authenticated;create role anon;create role service_role bypassrls;
 create schema auth;create schema cloud_private;
 create table auth.users(id uuid primary key,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
 create table auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz,not_after timestamptz);
 create table auth.mfa_factors(user_id uuid,status text);
 create table cloud_private.console_access(subject uuid,state text,expires_at timestamptz,invalid_before timestamptz);
 create table public.cloud_items(id uuid primary key, owner_id uuid);
 create table public.cloud_preferences(user_id uuid);
 create function auth.uid() returns uuid language sql stable as $$select '${user}'::uuid$$;
 create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('session_id',current_setting('test.sid'))$$;
 insert into auth.users values('${user}',now(),null,null);
 insert into auth.sessions values('${user}','${user}',now(),null),('${other}','${user}',now(),null);
 grant usage on schema cloud_private,auth to authenticated;
 grant select on public.cloud_items to authenticated;
 insert into public.cloud_items values ('${user}','${user}'),('${other}','${other}');
 `);
  await db.exec(
    require("fs").readFileSync(
      "supabase/migrations/20261224043351_workspace_controls.sql",
      "utf8",
    ),
  );
  await db.exec("set role authenticated;set test.sid='" + user + "'");
  const op = async (op, id = null) =>
    (await db.query("select public.cloud_device_control($1,$2) x", [op, id]))
      .rows[0].x;
  const ok = async () =>
    (await db.query("select cloud_private.session_allowed() x")).rows[0].x;
  assert(await ok());
  await op("enable");
  await db.exec("set test.sid='" + other + "'");
  assert.equal(await ok(), false);
  await assert.rejects(op("disable"));
  await assert.rejects(op("approve", user));
  const { code } = await op("request");
  await db.exec("set test.sid='" + user + "'");
  const { requests } = await op("status");
  assert.equal(requests[0].slice(0, 8), code);
  await db.exec(
    "reset role;update cloud_private.device_checks set requested=now()-interval '11 minutes' where approved=false;set role authenticated",
  );
  await assert.rejects(op("approve", requests[0]));
  await db.exec("set test.sid='" + other + "'");
  await op("request");
  await db.exec("set test.sid='" + user + "'");
  await op("approve", requests[0]);
  await db.exec("set test.sid='" + other + "'");
  assert(await ok());
  await db.exec(
    "insert into public.cloud_original_limits(item) values('" + user + "')",
  );
  await assert.rejects(
    db.exec(
      "insert into public.cloud_original_limits(item) values('" + other + "')",
    ),
  );
  await db.exec(
    "reset role;insert into auth.mfa_factors values('" + user + "','verified')",
  );
  assert.equal(await ok(), false);
  console.log(
    "Approval, blocked self approval, original ownership and MFA checks passed",
  );
  await db.close();
})().catch((e) => {
  console.error(e.message, e.position);
  process.exitCode = 1;
});
