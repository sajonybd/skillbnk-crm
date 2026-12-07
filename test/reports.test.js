import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.SESSION_SECRET = 'test-secret';
const { openDb } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedAdmin } = await import('../server/auth.js');
let server, base, cookie = '', db;
before(async () => {
  db = openDb(':memory:'); seedAdmin(db);
  server = createApp(db).listen(0); base = `http://localhost:${server.address().port}`;
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@skillbnk.local', password: 'admin123' }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
});
after(() => server.close());
test('daily plan: owner layout with targets and a follow-up section; work update has no carryover', async () => {
  const uid = db.prepare('SELECT id FROM users LIMIT 1').get().id;
  for (const [m, n] of [['email', 30], ['linkedin_dm', 20], ['linkedin_followup', 10]]) db.prepare('INSERT INTO member_targets(user_id, metric, daily_target) VALUES (?,?,?) ON CONFLICT(user_id, metric) DO UPDATE SET daily_target = excluded.daily_target').run(uid, m, n);
  const plan = await (await fetch(base + `/api/reports/plan?user=${uid}`, { headers: { cookie } })).json();
  const md = plan.copy || plan.markdown || JSON.stringify(plan);
  assert.match(md, /Daily Outreach Targets/); assert.match(md, /New emails: \*30\*/); assert.match(md, /## Follow-ups/);
  const eod = await (await fetch(base + `/api/reports/eod?user=${uid}`, { headers: { cookie } })).json();
  assert.doesNotMatch(eod.copy || '', /Carryover/);
});
test('work update names the qualified prospects with reason and next step', async () => {
  const uid = db.prepare('SELECT id FROM users LIMIT 1').get().id; const now = new Date().toISOString();
  const add = (f, l, co, ti, q, why, next) => { const id = db.prepare("INSERT INTO leads(first_name,last_name,company,title,quality,assessment,next_action,owner_id,created_at,updated_at,dedupe_key) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(f, l, co, ti, q, why, next, uid, now, now, f + l).lastInsertRowid;
    db.prepare("INSERT INTO activities(lead_id,user_id,type,note,meta,created_at) VALUES (?,?,'quality_change','',?,?)").run(id, uid, JSON.stringify({ to: q }), now); };
  add('Igor', 'Dorovskikh', 'EnGenious', 'CEO', 'Strategic Partnership', 'Runs a live 5-week AI testing program with students. Good fit.', 'Email the expert pilot invite with two sample videos');
  add('Big', 'Corp', 'MegaCo', 'VP', 'Not a Fit', '', '');
  const eod = await (await fetch(base + `/api/reports/eod?user=${uid}`, { headers: { cookie } })).json();
  assert.match(eod.copy, /Igor Dorovskikh\* \(CEO, EnGenious\): Strategic Partnership\. Runs a live 5-week AI testing program with students\./);
  assert.match(eod.copy, /Not a fit \(1\)/);
});
