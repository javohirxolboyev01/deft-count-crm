import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { addMonthsIso, currentPeriod, monthOf } from '../src/common/time';
import { dispatchDue, remindOverdue } from '../src/modules/notifications';
import { api, app, createUser, one, pool, q, resetDb, seedTeam, token } from './helpers';

let team: Awaited<ReturnType<typeof seedTeam>>;
let L: ReturnType<typeof api>;
let A1: ReturnType<typeof api>;
let A2: ReturnType<typeof api>;
let aosClient: number;
let qqsClient: number;

beforeAll(async () => {
  await resetDb();
  team = await seedTeam();
  L = api(await token('leader'));
  A1 = api(await token('acc1'));
  A2 = api(await token('acc2'));
});

describe('auth', () => {
  it('noto\'g\'ri parol 401, 5 marta xato -> bloklash 423', async () => {
    await createUser('victim', 'ACCOUNTANT');
    for (let i = 0; i < 5; i++) {
      const r = await request(app).post('/api/auth/login').send({ login: 'victim', password: 'xato-parol' });
      expect(r.status).toBe(401);
    }
    const r = await request(app).post('/api/auth/login').send({ login: 'victim', password: 'Parol123!' });
    expect(r.status).toBe(423);
  });

  it('refresh token aylanadi, eskisi qayta ishlatilsa sessiyalar yopiladi', async () => {
    const login = await request(app).post('/api/auth/login').send({ login: 'acc2', password: 'Parol123!' });
    const cookie = login.headers['set-cookie'];
    const r1 = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(r1.status).toBe(200);
    // 30 soniya ichida: parallel tablar poygasi deb hisoblanadi
    const race = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(race.body.code).toBe('REFRESH_RACE');
    await pool.query(`UPDATE refresh_token SET revoked_at = now() - interval '1 minute' WHERE revoked_at IS NOT NULL`);
    const reuse = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(reuse.status).toBe(401);
    expect(reuse.body.code).toBe('REFRESH_REUSED');
    const r2 = await request(app).post('/api/auth/refresh').set('Cookie', r1.headers['set-cookie']);
    expect(r2.status).toBe(401); // butun zanjir yopilgan
  });

  it('buxgalter /api/users ga kira olmaydi (403), rahbar kiradi', async () => {
    expect((await A1.get('/api/users')).status).toBe(403);
    expect((await L.get('/api/users')).status).toBe(200);
    expect((await request(app).get('/api/users')).status).toBe(401);
  });

  it('yangi parol faqat 6–12 ta raqam', async () => {
    const base = { fullName: 'Pin Test', role: 'ACCOUNTANT' };
    for (const password of ['12345', '1234567890123', 'abc123', '12 456', 'Parol123!']) {
      expect((await L.post('/api/users', { ...base, login: 'pintest', password })).status).toBe(400);
    }
    const r = await L.post('/api/users', { ...base, login: 'pintest', password: '135792468' });
    expect(r.status).toBe(201);
    expect((await request(app).post('/api/auth/login').send({ login: 'pintest', password: '135792468' })).status).toBe(200);
    expect((await L.post(`/api/users/${r.body.id}/reset-password`, { password: 'abcdef' })).status).toBe(400);
    await L.patch(`/api/users/${r.body.id}`, { active: false });
  });

  it('rahbar tarixsiz xodimni o\'chiradi; tarixi bor xodim va o\'zi o\'chirilmaydi', async () => {
    const fresh = await createUser('fresh', 'ACCOUNTANT');
    await token('fresh'); // refresh_token yozuvi o'chirishga xalaqit bermaydi
    expect((await A1.del(`/api/users/${fresh}`)).status).toBe(403);
    expect((await L.del(`/api/users/${fresh}`)).status).toBe(200);
    expect(await one(pool, 'SELECT id FROM app_user WHERE id = $1', [fresh])).toBeFalsy();
    expect(await one(pool, `SELECT id FROM audit_log WHERE entity = 'app_user' AND entity_id = $1 AND action = 'DELETE'`, [fresh])).toBeTruthy();

    // Tarixi bor xodim (audit_log'da actor, mijozi bor): bazada qoladi, lekin ro'yxatdan yo'qoladi, kira olmaydi, login bo'shaydi
    const other = await createUser('leader2', 'LEADER');
    const L2 = api(await token('leader2'));
    await L2.patch(`/api/users/${team.acc2}`, { fullName: 'Bobur Aliyev' });
    expect((await L.del(`/api/users/${other}`)).status).toBe(200);
    expect(await one(pool, 'SELECT login, active, deleted_at FROM app_user WHERE id = $1', [other])).toMatchObject({ login: `leader2~${other}`, active: false });
    expect((await L.get('/api/users')).body.some((u: { id: number }) => u.id === other)).toBe(false);
    expect((await request(app).post('/api/auth/login').send({ login: 'leader2', password: 'Parol123!' })).status).toBe(401);
    expect((await L.del(`/api/users/${other}`)).status).toBe(404);
    expect((await L.patch(`/api/users/${other}`, { active: true })).status).toBe(404);
    expect((await L.post('/api/users', { fullName: 'Yangi', login: 'leader2', password: '135792468', role: 'LEADER' })).status).toBe(201);
    await L.patch(`/api/users/${(await one(pool, `SELECT id FROM app_user WHERE login = 'leader2'`)).id}`, { active: false });

    // Buxgalter o'chirilsa mijozlari buxgalterisiz qoladi
    const acc = await createUser('acc-del', 'ACCOUNTANT');
    const c = await L.post('/api/clients', { stir: '309111222', name: 'DEL TEST', taxType: 'AOS', accountantId: acc, inWorks: true });
    expect(c.status).toBe(201);
    expect((await L.del(`/api/users/${acc}`)).status).toBe(200);
    expect((await one(pool, 'SELECT accountant_id FROM client WHERE id = $1', [c.body.id])).accountant_id).toBeNull();
    expect(await one(pool, `SELECT id FROM task WHERE assignee_id = $1 AND status <> 'DONE'`, [acc])).toBeFalsy();

    expect((await L.del(`/api/users/${team.leader}`)).body.code).toBe('SELF_DELETE');
    expect((await L.del('/api/users/999999')).status).toBe(404);
  });
});

describe('mijozlar', () => {
  it('rahbar yaratadi, soliq turi tarixi saqlanadi; buxgalter yarata olmaydi', async () => {
    const r = await L.post('/api/clients', { stir: '305123456', name: 'SHERPROM STROY', taxType: 'AOS', accountantId: team.acc1, inWorks: true });
    expect(r.status).toBe(201);
    aosClient = r.body.id;
    const r2 = await L.post('/api/clients', { stir: '306234567', name: 'INSAR MIX TRADE', taxType: 'QQS', accountantId: team.acc2, inWorks: true });
    qqsClient = r2.body.id;
    expect((await A1.post('/api/clients', { stir: '307345678', name: 'X', taxType: 'AOS' })).status).toBe(403);
    expect((await L.post('/api/clients', { stir: '305123456', name: 'dup', taxType: 'AOS' })).status).toBe(409);
    expect((await L.post('/api/clients', { stir: '307345678', name: 'X', taxType: 'NDS' })).status).toBe(400);
    const card = await L.get(`/api/clients/${aosClient}`);
    expect(card.body.taxHistory).toHaveLength(1);
    expect(card.body.taxHistory[0].taxType).toBe('AOS');
  });

  it('buxgalter faqat o\'z mijozini ko\'radi (serverda)', async () => {
    const list = await A1.get('/api/clients');
    expect(list.body.items.map((c: any) => c.id)).toEqual([aosClient]);
    expect((await A1.get(`/api/clients/${qqsClient}`)).status).toBe(404);
    // O'z mijozi: hamma maydon, faqat javobgar buxgalter, holat va oylik to'lov — rahbar (2026-12-17)
    expect((await A1.patch(`/api/clients/${aosClient}`, { accountantId: team.acc2 })).status).toBe(403);
    expect((await A1.patch(`/api/clients/${aosClient}`, { status: 'ZERO_REPORT' })).status).toBe(403);
    expect((await A1.patch(`/api/clients/${aosClient}`, { monthlyFee: 100 })).status).toBe(403);
    expect((await A1.patch(`/api/clients/${aosClient}`, { inWorks: false })).status).toBe(403);
    const own = (await A1.get(`/api/clients/${aosClient}`)).body;
    expect((await A1.patch(`/api/clients/${aosClient}`, { stir: own.stir, name: own.name, taxType: 'AOS' })).status).toBe(200);
    expect((await A1.patch(`/api/clients/${aosClient}`, { phone: '+998901112233' })).status).toBe(200);
    // Aloqador shaxslar (V58): buxgalter ham yozadi, bo'sh qatorlar tashlanadi
    const rel = await A1.patch(`/api/clients/${aosClient}`, {
      relatedPersons: [{ name: 'Arendator — Ali aka', phone: '+998 90 111 22 33' }, { name: ' ', phone: '' }, { name: '', phone: '+998 93 444 55 66' }],
    });
    expect(rel.status).toBe(200);
    expect(rel.body.relatedPersons).toEqual([{ name: 'Arendator — Ali aka', phone: '+998 90 111 22 33' }, { name: '', phone: '+998 93 444 55 66' }]);
    expect((await L.get(`/api/clients/${aosClient}`)).body.relatedPersons).toHaveLength(2);
    // Boshqa buxgalterning mijozi — yo'q
    expect((await A1.patch(`/api/clients/${qqsClient}`, { phone: '+998901112233' })).status).toBe(404);
  });

  it('qidiruv: kirillcha so\'rov lotin nomni topadi', async () => {
    const r = await L.get('/api/clients?search=' + encodeURIComponent('шерпром'));
    expect(r.body.items.map((c: any) => c.id)).toContain(aosClient);
  });

  it("oy joyida, muddat keyingi oyda (V36): oktyabr katagi = oktyabr vazifasi, sarlavhada 15.11 / 20.11 / 25.11", async () => {
    const cur = currentPeriod();
    const next = monthOf(addMonthsIso(cur, 1));
    const g = await L.get('/api/monthly-grid');
    expect(g.body.period).toBe(monthOf(cur));
    const col = (code: string) => g.body.columns.find((c: any) => c.code === code);
    expect(col('JSHDS').dueDate).toBe(`${next}-15`);
    expect(col('QQS').dueDate).toBe(`${next}-20`);
    expect(col('INPS').dueDate).toBe(`${next}-25`);
    const cell = g.body.rows.find((r: any) => r.clientId === aosClient).cells[col('JSHDS').reportTypeId];
    const t = await one(pool, `SELECT to_char(period, 'YYYY-MM') AS p, to_char(due_at AT TIME ZONE 'Asia/Tashkent', 'YYYY-MM-DD') AS due FROM task WHERE id = $1`, [cell.taskId]);
    expect(t).toEqual({ p: monthOf(cur), due: `${next}-15` });
  });

  it("doimiy ish muddati Sozlamadan (keyingi oyning N-kuni); ochiq vazifalar yangi muddatga o'tadi", async () => {
    const w = (await L.get('/api/settings/routine-works')).body.find((x: any) => x.name === 'Ish haqi hisoblash');
    expect(w.dueDay).toBe(5);
    expect((await A1.patch(`/api/settings/routine-works/${w.id}`, { dueDay: 7 })).status).toBe(403);
    expect((await L.patch(`/api/settings/routine-works/${w.id}`, { dueDay: 7 })).status).toBe(200);
    const t = await one(
      pool,
      `SELECT to_char(due_at AT TIME ZONE 'Asia/Tashkent', 'YYYY-MM-DD') AS due, to_char(period, 'YYYY-MM') AS p FROM task
       WHERE kind = 'ROUTINE' AND routine_type_id = $1 AND status = 'TODO' ORDER BY period DESC LIMIT 1`,
      [w.id],
    );
    expect(t.due).toBe(`${monthOf(addMonthsIso(`${t.p}-01`, 1))}-07`);
    await L.patch(`/api/settings/routine-works/${w.id}`, { dueDay: 5 });
  });

  it('soliq turi o\'zgarishi tarixga yoziladi va oylik jadval yangilanadi', async () => {
    const r = await L.patch(`/api/clients/${qqsClient}`, { taxType: 'AOS' });
    expect(r.status).toBe(200);
    const card = await L.get(`/api/clients/${qqsClient}`);
    expect(card.body.taxHistory.map((h: any) => h.taxType)).toEqual(['AOS', 'QQS']);
    const grid = await L.get('/api/monthly-grid');
    const cols = Object.fromEntries(grid.body.columns.map((c: any) => [c.code, c.reportTypeId]));
    const row = grid.body.rows.find((x: any) => x.clientId === qqsClient);
    expect(row.cells[cols.QQS].state).toBe('X');
    expect(row.cells[cols.AOS].state).not.toBe('X');
    await L.patch(`/api/clients/${qqsClient}`, { taxType: 'QQS' });
  });

  it('buxgalter almashtirish: ochiq vazifalar yangisiga o\'tadi', async () => {
    await L.patch(`/api/clients/${qqsClient}`, { accountantId: team.acc1 });
    const open = await one(
      pool,
      `SELECT count(*)::int AS n FROM task WHERE client_id = $1 AND assignee_id = $2 AND status <> 'DONE'`,
      [qqsClient, team.acc2],
    );
    expect(open.n).toBe(0);
    await L.patch(`/api/clients/${qqsClient}`, { accountantId: team.acc2 });
  });

  it('buxgalter keyin tayinlansa biriktirilmagan vazifalar unga o\'tadi (buxgalter vazifasi bo\'lmagan hisobot bo\'sh qoladi)', async () => {
    const c = await L.post('/api/clients', { stir: '309333444', name: 'ORPHAN TEST', taxType: 'AOS', inWorks: true });
    expect(c.status).toBe(201);
    const count = (where: string) =>
      one(pool, `SELECT count(*)::int AS n FROM task t LEFT JOIN report_type rt ON rt.id = t.report_type_id WHERE t.client_id = $1 AND ${where}`, [c.body.id]);
    expect((await count('t.assignee_id IS NOT NULL')).n).toBe(0);
    expect((await count("t.kind = 'ROUTINE'")).n).toBeGreaterThan(0);

    await L.patch(`/api/clients/${c.body.id}`, { accountantId: team.acc1 });
    expect((await count(`t.kind = 'ROUTINE' AND t.assignee_id IS DISTINCT FROM ${team.acc1}`)).n).toBe(0);
    expect((await count(`rt.code = 'INPS' AND t.assignee_id = ${team.acc1}`)).n).toBe(1);
    expect((await count(`rt.code = 'JSHDS' AND t.assignee_id IS NULL`)).n).toBe(1);
    await L.patch(`/api/clients/${c.body.id}`, { accountantId: null });
  });
});

describe('sozlamalar', () => {
  it('11-chi faol ish qo\'shilmaydi (409 ROUTINE_LIMIT); buxgalter o\'zgartira olmaydi', async () => {
    expect((await A1.post('/api/settings/routine-works', { name: 'x' })).status).toBe(403);
    expect((await L.post('/api/settings/routine-works', { name: '9-ish' })).status).toBe(201);
    expect((await L.post('/api/settings/routine-works', { name: '10-ish' })).status).toBe(201);
    const r = await L.post('/api/settings/routine-works', { name: '11-ish' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('ROUTINE_LIMIT');
    expect((await A1.patch('/api/settings/report-types/1', { dueDay: 10 })).status).toBe(403);
    expect((await A1.get('/api/settings/report-types')).status).toBe(200);
  });

  it("oylik ishni o'chirish: vazifasiz — butunlay, vazifali — yumshoq (ochiq vazifa bekor), INPS o'chirilmaydi", async () => {
    const list = async () => (await L.get('/api/settings/routine-works')).body as any[];
    const inps = (await list()).find((x) => x.reportTypeId);
    expect((await L.del(`/api/settings/routine-works/${inps.id}`)).status).toBe(409);
    // Vazifasiz ish (yangi ish endi darhol vazifali, shuning uchun to'g'ridan-to'g'ri, faolsiz yoziladi)
    const xato = await one<{ id: number }>(
      pool,
      `INSERT INTO routine_work_type (name, name_ru, sort_order, active) VALUES ('xato-ish', 'xato-ish', 99, false) RETURNING id`,
    );
    expect((await A1.del(`/api/settings/routine-works/${xato!.id}`)).status).toBe(403);
    const hard = await L.del(`/api/settings/routine-works/${xato!.id}`);
    expect(hard.status).toBe(200);
    expect(hard.body).toEqual({ deleted: 'HARD', cancelled: 0 });
    expect(await one(pool, 'SELECT id FROM routine_work_type WHERE id = $1', [xato!.id])).toBeFalsy();
    // Vazifasi bor ish: qo'shilganda joriy ish oyidan vazifalari yaratilgan
    const w9 = (await list()).find((x) => x.name === '9-ish');
    const open = (await one<{ n: number }>(
      pool,
      `SELECT count(*)::int AS n FROM task WHERE routine_type_id = $1 AND status = 'TODO'`,
      [w9.id],
    ))!.n;
    expect(open).toBeGreaterThan(0);
    const soft = await L.del(`/api/settings/routine-works/${w9.id}`);
    expect(soft.body).toEqual({ deleted: 'SOFT', cancelled: open });
    expect((await list()).some((x) => x.id === w9.id)).toBe(false);
    expect(await one(pool, `SELECT 1 FROM task WHERE routine_type_id = $1 AND status <> 'CANCELLED'`, [w9.id])).toBeFalsy();
    expect((await L.patch(`/api/settings/routine-works/${w9.id}`, { active: true })).status).toBe(404);
    expect((await L.del(`/api/settings/routine-works/${w9.id}`)).status).toBe(404);
    // Avvalgi holat: 10 ta faol ish
    expect((await L.post('/api/settings/routine-works', { name: '9-ish' })).status).toBe(201);
  });

  it("yangi ish joriy ish oyidan darhol chiqadi: Buxgalter ishlarida katak bosiladi, qayta yoqilsa ham", async () => {
    const work = (await L.get('/api/settings/routine-works')).body.find((x: any) => x.name === '9-ish');
    const wp = addMonthsIso(currentPeriod(), -1);
    expect(work.effectiveFrom.slice(0, 10)).toBe(wp);
    const periods = await q<{ period: string }>(
      pool,
      `SELECT DISTINCT to_char(period, 'YYYY-MM-DD') AS period FROM task WHERE routine_type_id = $1 AND status = 'TODO' ORDER BY 1`,
      [work.id],
    );
    expect(periods.map((p) => p.period)).toEqual([wp, currentPeriod()]);
    // Ish oyi jadvalida katak "na" emas va bosiladigan vazifa bor
    const works = (await L.get(`/api/works?month=${monthOf(wp)}`)).body;
    const cells = works.items.map((r: any) => r.cells[work.id]).filter((c: any) => c.taskId);
    expect(cells.length).toBeGreaterThan(0);
    expect(cells[0].next).toMatchObject({ kind: 'TASK', month: monthOf(wp) });
    // Faolsizlantirib qayta yoqish: bekor qilingan/yetishmayotgan vazifalar qaytadi
    await pool.query(`UPDATE task SET status = 'CANCELLED', prev_status = status WHERE routine_type_id = $1`, [work.id]);
    expect((await L.patch(`/api/settings/routine-works/${work.id}`, { active: false })).status).toBe(200);
    expect((await L.patch(`/api/settings/routine-works/${work.id}`, { active: true })).status).toBe(200);
    expect(await one(pool, `SELECT 1 FROM task WHERE routine_type_id = $1 AND period = $2 AND status = 'TODO'`, [work.id, wp])).toBeTruthy();
  });

  it('muddat kuni o\'zgarsa joriy oyning ochiq vazifalari ko\'chadi, bajarilgani tegilmaydi', async () => {
    const tasks = await q(
      pool,
      `SELECT t.id FROM task t JOIN report_type rt ON rt.id = t.report_type_id
       WHERE rt.code = 'JSHDS' AND t.status = 'TODO' ORDER BY t.id LIMIT 2`,
    );
    expect(tasks.length).toBe(2);
    await pool.query(`UPDATE task SET status = 'DONE', done_at = now() WHERE id = $1`, [tasks[1].id]);
    const due = async (id: number) =>
      (await one(pool, `SELECT to_char(due_at AT TIME ZONE 'Asia/Tashkent', 'DD') AS d FROM task WHERE id = $1`, [id])).d;
    const doneBefore = await due(tasks[1].id);
    expect((await L.patch('/api/settings/report-types/1', { dueDay: 25 })).status).toBe(200);
    expect(await due(tasks[0].id)).toBe('25');
    expect(await due(tasks[1].id)).toBe(doneBefore);
    await L.patch('/api/settings/report-types/1', { dueDay: 15 });
    expect(await due(tasks[0].id)).toBe('15');
    await pool.query(`UPDATE task SET status = 'TODO', done_at = NULL WHERE id = $1`, [tasks[1].id]);
  });
});

describe('vazifalar: holat, taymer, Bajarildi va undo', () => {
  let inps: number;
  beforeAll(async () => {
    inps = (
      await one(
        pool,
        `SELECT t.id FROM task t JOIN report_type rt ON rt.id = t.report_type_id WHERE t.client_id = $1 AND rt.code = 'INPS' AND t.status <> 'CANCELLED'`,
        [aosClient],
      )
    ).id;
  });

  it('boshqa buxgalter vazifasiga ruxsat yo\'q', async () => {
    expect((await A2.patch(`/api/tasks/${inps}/status`, { status: 'IN_PROGRESS' })).status).toBe(403);
  });

  it('Jarayonda -> taymer yoqiladi; boshqa vazifada yangi taymer eskisini to\'xtatadi', async () => {
    const r = await A1.patch(`/api/tasks/${inps}/status`, { status: 'IN_PROGRESS' });
    expect(r.status).toBe(200);
    expect(r.body.timerStartedAt).not.toBeNull();
    const other = (await one(pool, `SELECT id FROM task WHERE client_id = $1 AND kind = 'ROUTINE' LIMIT 1`, [aosClient])).id;
    await A1.patch(`/api/tasks/${other}/status`, { status: 'IN_PROGRESS' });
    const open = await q(pool, 'SELECT task_id FROM time_entry WHERE user_id = $1 AND ended_at IS NULL', [team.acc1]);
    expect(open.map((o) => o.task_id)).toEqual([other]);
    await A1.patch(`/api/tasks/${other}/status`, { status: 'WAITING_CLIENT' });
    expect((await q(pool, 'SELECT 1 FROM time_entry WHERE task_id = $1 AND ended_at IS NULL', [other])).length).toBe(0);
  });

  it('Bajarildi -> rahbarga xabar 5s+ keyin; undo 5s ichida -> xabar bekor, yuborilmaydi', async () => {
    const done = await A1.post(`/api/tasks/${inps}/done`);
    expect(done.body.status).toBe('DONE');
    const n = await one(pool, `SELECT id, deliver_at - now() > interval '4 seconds' AS delayed FROM notification WHERE task_id = $1 AND kind = 'TASK_DONE'`, [inps]);
    expect(n.delayed).toBe(true);
    const undo = await A1.post(`/api/tasks/${inps}/undo-done`);
    expect(undo.status).toBe(200);
    expect(undo.body.status).toBe('IN_PROGRESS');
    // Vaqtni "oldinga suramiz": dispatcher baribir bekor qilinganni yubormaydi
    await pool.query(`UPDATE notification SET deliver_at = now() - interval '1 second' WHERE task_id = $1`, [inps]);
    await dispatchDue(async () => undefined);
    const after = await one(pool, 'SELECT delivered_at, cancelled_at FROM notification WHERE id = $1', [n.id]);
    expect(after.delivered_at).toBeNull();
    expect(after.cancelled_at).not.toBeNull();
  });

  it('5 soniyadan keyin undo 409; xabar yetkaziladi', async () => {
    await A1.post(`/api/tasks/${inps}/done`);
    await pool.query(`UPDATE task SET done_at = now() - interval '6 seconds' WHERE id = $1`, [inps]);
    const undo = await A1.post(`/api/tasks/${inps}/undo-done`);
    expect(undo.status).toBe(409);
    expect(undo.body.code).toBe('UNDO_EXPIRED');
    await pool.query(`UPDATE notification SET deliver_at = now() WHERE task_id = $1 AND cancelled_at IS NULL`, [inps]);
    await dispatchDue(async () => undefined);
    const list = await L.get('/api/notifications');
    expect(list.body.items.some((x: any) => x.taskId === inps && x.kind === 'TASK_DONE')).toBe(true);
    expect((await L.get('/api/notifications/unread-count')).body.count).toBeGreaterThan(0);
  });

  it('DONE -> TODO faqat rahbar', async () => {
    expect((await A1.patch(`/api/tasks/${inps}/status`, { status: 'TODO' })).status).toBe(403);
    expect((await L.patch(`/api/tasks/${inps}/status`, { status: 'TODO' })).status).toBe(200);
  });

  it('Telegram: chat_id bo\'lmasa faqat ilova ichida; bog\'langan bo\'lsa TELEGRAM ham (bot sozlanmagan -> yo\'q)', async () => {
    const rows = await q(pool, `SELECT DISTINCT channel FROM notification`);
    expect(rows.map((r) => r.channel)).toEqual(['APP']);
  });

  it('checklist qo\'shish/belgilash/o\'chirish', async () => {
    const it1 = await A1.post(`/api/tasks/${inps}/checklist`, { text: 'Hujjatlarni tekshirish' });
    expect(it1.status).toBe(201);
    expect((await A1.patch(`/api/tasks/${inps}/checklist/${it1.body.id}`, { done: true })).body.done).toBe(true);
    expect((await A1.del(`/api/tasks/${inps}/checklist/${it1.body.id}`)).status).toBe(204);
  });
});

describe('eslatma: muddat o\'tdi', () => {
  it('buxgalter va rahbarga bir marta', async () => {
    const t = (await one(pool, `SELECT id FROM task WHERE assignee_id = $1 AND status = 'TODO' LIMIT 1`, [team.acc1])).id;
    await pool.query(`UPDATE task SET due_at = now() - interval '1 hour', overdue_notified_at = NULL WHERE id = $1`, [t]);
    await pool.query(`UPDATE task SET overdue_notified_at = now() WHERE id <> $1`, [t]);
    await remindOverdue();
    await remindOverdue();
    const rows = await q(pool, `SELECT user_id FROM notification WHERE task_id = $1 AND kind = 'TASK_OVERDUE' ORDER BY user_id`, [t]);
    expect(rows.map((r) => r.user_id)).toEqual([team.leader, team.acc1]);
  });
});

describe('oylik jadval', () => {
  it('buxgalter faqat o\'z korxonalarini ko\'radi, katakni bosa olmaydi; rahbar bosishi DONE qiladi', async () => {
    const g = await A1.get('/api/monthly-grid');
    const all = (await L.get('/api/monthly-grid')).body.rows;
    const own = all.filter((r: any) => r.accountantId === team.acc1).map((r: any) => r.clientId);
    expect(g.body.rows.map((r: any) => r.clientId)).toEqual(own);
    expect(own).toContain(aosClient);
    expect(own).not.toContain(qqsClient);
    expect(all.length).toBeGreaterThan(own.length);
    // Boshqa buxgalterni so'rab bo'lmaydi: server baribir o'zinikini beradi
    expect((await A1.get(`/api/monthly-grid?accountantId=${team.acc2}`)).body.rows.map((r: any) => r.clientId)).toEqual(own);
    const cols = Object.fromEntries(g.body.columns.map((c: any) => [c.code, c.reportTypeId]));
    const row = g.body.rows.find((r: any) => r.clientId === aosClient);
    expect(row.cells[cols.QQS].state).toBe('X');
    expect(row.cells[cols.FOYDA].state).toBe('X');
    const jshds = row.cells[cols.JSHDS];
    // Buxgalter jadvalni faqat ko'radi
    expect((await A1.post(`/api/monthly-grid/cell/${jshds.taskId}/done`)).status).toBe(403);
    expect((await A1.get('/api/monthly-grid')).body.rows.find((r: any) => r.clientId === aosClient).cells[cols.JSHDS].state).not.toBe('1');
    const r = await L.post(`/api/monthly-grid/cell/${jshds.taskId}/done`);
    expect(r.status).toBe(200);
    const g2 = await A1.get('/api/monthly-grid');
    expect(g2.body.rows.find((r: any) => r.clientId === aosClient).cells[cols.JSHDS].state).toBe('1');
  });

  it('Excel yuklab olish: buxgalterga faqat o\'z mijozlari, katak 1/0/X', async () => {
    const ExcelJS = (await import('exceljs')).default;
    const read = async (r: request.Response) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(r.body);
      const ws = wb.worksheets[0];
      const head = (ws.getRow(1).values as any[]).slice(1).map(String);
      const rows = [] as any[][];
      ws.eachRow((row, n) => n > 1 && rows.push((row.values as any[]).slice(1)));
      return { head, rows };
    };
    const bin = (req: request.Test) => req.buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    const r = await bin(A1.get('/api/monthly-grid/export.xlsx'));
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('spreadsheetml');
    const { head, rows: allRows } = await read(r);
    // Buxgalterga faqat o'z korxonalari
    expect(allRows.some((x) => x[1] === '306234567')).toBe(false);
    const rows = allRows.filter((x) => x[1] === '305123456');
    expect(rows).toHaveLength(1);
    const col = (prefix: string) => head.findIndex((x) => x.toUpperCase().startsWith(prefix));
    expect(rows[0][col('QQS')]).toBe('X');
    expect(rows[0][col('JSHDS')]).toBe('1');
    expect(['0', '1']).toContain(rows[0][col('INPS')]);
    // Holat ustuni ekranda "0", Excel'da esa import formatidagidek X (holat yo'q)
    expect(rows[0][col('DIVIDEND')]).toBe('X');
    const all = await read(await bin(L.get('/api/monthly-grid/export.xlsx')));
    expect(all.rows.length).toBeGreaterThan(allRows.length);
  });
  it('Dividend: holat belgilanmagan katak "0" (qat\'iy "—" emas), bosilsa belgilanadi va vazifa chiqadi; bekor qilsa qaytadi', async () => {
    const g = await L.get('/api/monthly-grid');
    const cols = Object.fromEntries(g.body.columns.map((c: any) => [c.code, c.reportTypeId]));
    const cell = () => A2.get('/api/monthly-grid').then((r) => r.body.rows.find((r: any) => r.clientId === qqsClient).cells[cols.DIVIDEND]);
    expect(g.body.rows.find((r: any) => r.clientId === qqsClient).cells[cols.DIVIDEND]).toMatchObject({ state: '0', taskId: null, noEvent: true, markable: true });
    // AOS mijozga Dividend va Norezident foyda soliq turi bo'yicha topshirilmaydi (V38): qat'iy "—", bosib bo'lmaydi
    expect(g.body.rows.find((r: any) => r.clientId === aosClient).cells[cols.DIVIDEND]).toMatchObject({ state: 'X' });
    expect(g.body.rows.find((r: any) => r.clientId === aosClient).cells[cols.NOREZIDENT_FOYDA]).toMatchObject({ state: 'X' });
    expect(g.body.rows.find((r: any) => r.clientId === aosClient).cells[cols.NOREZIDENT_FOYDA].markable).toBeUndefined();

    // QQS mijoz 2-buxgalterniki (holat belgisi mijoz kartasi orqali)
    const url = `/api/clients/${qqsClient}/events/${cols.DIVIDEND}/${g.body.eventMonth}`;
    expect((await A2.put(url)).status).toBe(200);
    const marked = await cell();
    expect(marked.state).toBe('0');
    expect(marked.taskId).toBeTruthy();
    expect(marked.markable).toBeUndefined();
    expect(marked.noEvent).toBeUndefined();

    expect((await A2.del(url)).status).toBe(200);
    expect(await cell()).toMatchObject({ state: '0', taskId: null, noEvent: true, markable: true });

    // Ikki oy keyingi jadvalda belgilab bo'lmaydi (server faqat joriy va o'tgan holat oyini qabul qiladi)
    const [y, m] = g.body.period.split('-').map(Number);
    const later = new Date(Date.UTC(y, m + 1, 1)).toISOString().slice(0, 7);
    const g3 = await A2.get(`/api/monthly-grid?month=${later}`);
    expect(g3.body.eventMonth).toBeNull();
    expect(g3.body.rows.find((r: any) => r.clientId === qqsClient).cells[cols.DIVIDEND]).toMatchObject({ state: '0', noEvent: true });
    expect(g3.body.rows.find((r: any) => r.clientId === qqsClient).cells[cols.DIVIDEND].markable).toBeUndefined();
  });
  it("Excel kabi katak: rahbar istalgan katakka 1/0/X qo'yadi, soliq turi to'smaydi; tanlov keyingi oyga o'tadi (V30)", async () => {
    const g = await L.get('/api/monthly-grid');
    const month = g.body.period;
    const cols = Object.fromEntries(g.body.columns.map((c: any) => [c.code, c.reportTypeId]));
    const cell = async (code: string) =>
      (await L.get(`/api/monthly-grid?month=${month}`)).body.rows.find((r: any) => r.clientId === aosClient).cells[cols[code]];
    const put = (who: typeof L, code: string, value: string) => who.put('/api/monthly-grid/cell', { clientId: aosClient, reportTypeId: cols[code], month, value });

    // AOS to'lovchida QQS qoida bo'yicha X — qo'lda 0 qilinadi: vazifa yaratiladi
    expect((await cell('QQS')).state).toBe('X');
    expect((await put(L, 'QQS', '0')).status).toBe(200);
    const open = await cell('QQS');
    expect(['0', '!']).toContain(open.state);
    expect(open.taskId).toBeTruthy();
    // 1 — Bajarildi (javobda vazifa: undo uchun)
    const done = await put(L, 'QQS', '1');
    expect(done.body.task).toMatchObject({ id: open.taskId, status: 'DONE' });
    expect((await cell('QQS')).state).toBe('1');
    // 1 -> 0: qayta ochiladi. Bajarilgan vazifada eski muddat qolgan bo'lsa (V36 surilishidan oldingi) — qoidadan
    // qayta hisoblanadi, darhol "!" bo'lmaydi (V37)
    await pool.query(`UPDATE task SET due_at = now() - interval '20 days' WHERE id = $1`, [open.taskId]);
    await put(L, 'QQS', '0');
    expect(await cell('QQS')).toMatchObject({ state: '0', taskStatus: 'TODO' });
    const qqsDue = `SELECT due_at = fn_task_rule_due_at(id, '18:00') AS ok, due_at > now() AS future FROM task WHERE id = $1`;
    expect(await one(pool, qqsDue, [open.taskId])).toEqual({ ok: true, future: true });
    // Eski muddat bilan ochiq qolgan vazifa ("!"): 0 tanlansa muddat qoidaga qaytadi, "○" bo'ladi (V39)
    await pool.query(`UPDATE task SET due_at = now() - interval '20 days' WHERE id = $1`, [open.taskId]);
    expect((await cell('QQS')).state).toBe('!');
    await put(L, 'QQS', '0');
    expect(await cell('QQS')).toMatchObject({ state: '0', taskStatus: 'TODO' });
    expect(await one(pool, qqsDue, [open.taskId])).toEqual({ ok: true, future: true });
    // Topshiriladigan hisobotga X: vazifa bekor (o'chirilmaydi)
    const jshds = (await cell('JSHDS')).taskId;
    expect((await put(L, 'JSHDS', 'X')).status).toBe(200);
    expect(await cell('JSHDS')).toMatchObject({ state: 'X', taskId: null });
    expect((await one(pool, 'SELECT status FROM task WHERE id = $1', [jshds])).status).toBe('CANCELLED');
    // Tanlov keyingi oyga ham o'tadi (Exceldagidek nusxa)
    const next = await one(pool, `SELECT (date_trunc('month', $1::date) + interval '1 month')::date AS p`, [`${month}-01`]);
    const ap = await q(pool, 'SELECT report_type_id, applicable FROM fn_report_applicability($1) WHERE client_id = $2', [next.p, aosClient]);
    expect(ap.find((x) => Number(x.report_type_id) === cols.QQS)?.applicable).toBe(true);
    expect(ap.find((x) => Number(x.report_type_id) === cols.JSHDS)?.applicable).toBe(false);
    // Qaytarish: JSHDS yana 0 — bekor qilingan vazifa qayta ochiladi, eski muddat qoidadan qayta hisoblanadi
    await pool.query(`UPDATE task SET due_at = now() - interval '20 days' WHERE id = $1`, [jshds]);
    await put(L, 'JSHDS', '0');
    expect(await cell('JSHDS')).toMatchObject({ taskId: jshds, state: '0' });
    expect(await one(pool, qqsDue, [jshds])).toEqual({ ok: true, future: true });
    // Faqat rahbar; noto'g'ri qiymat rad etiladi
    expect((await put(A1, 'QQS', 'X')).status).toBe(403);
    expect((await put(L, 'QQS', '2')).status).toBe(400);
    expect((await L.get(`/api/monthly-grid/client/${aosClient}`)).status).toBe(404);
  });
});

describe("«Mijozlar» bo'limi (V51): hamma mijoz Hisobot topshirishda, Buxgalter ishlari — rahbar tanlovi", () => {
  const sections = (id: number) => one(pool, 'SELECT in_reports, in_works FROM client WHERE id = $1', [id]);
  const openRoutine = async (id: number) =>
    (await one(pool, `SELECT count(*)::int AS n FROM task WHERE client_id = $1 AND kind = 'ROUTINE' AND status IN ('TODO', 'IN_PROGRESS', 'WAITING_CLIENT')`, [id])).n;

  it("yangi mijoz: Hisobot topshirishda har doim, Buxgalter ishlarida faqat tanlansa; takror STIR — 409", async () => {
    const body = { stir: '402000001', name: 'BOLIM MCHJ', taxType: 'AOS', status: 'ACTIVE' };
    const r = await L.post('/api/clients', body);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ inReports: true, inWorks: false });
    const id = r.body.id;
    expect(await sections(id)).toEqual({ in_reports: true, in_works: false });
    expect((await L.get('/api/monthly-grid?search=402000001')).body.rows.map((x: any) => x.clientId)).toEqual([id]);
    expect((await L.get('/api/works?search=402000001')).body.items).toHaveLength(0);
    // Doimiy ish chiqmaydi, hisobot chiqadi
    expect(await openRoutine(id)).toBe(0);
    expect((await one(pool, `SELECT count(*)::int AS n FROM task WHERE client_id = $1 AND kind = 'REPORT'`, [id])).n).toBeGreaterThan(0);

    const dup = await L.post('/api/clients', { ...body, name: 'BOSHQA NOM', inWorks: true });
    expect(dup.status).toBe(409);
    expect(dup.body.details).toEqual({ clientId: id, ended: false });

    const both = await L.post('/api/clients', { ...body, stir: '402000005', name: 'IKKALA MCHJ', inWorks: true });
    expect(both.body).toMatchObject({ inReports: true, inWorks: true });
    expect(await openRoutine(both.body.id)).toBeGreaterThan(0);
    expect((await L.get('/api/works?search=402000005')).body.items).toHaveLength(1);
    // Faqat rahbar
    expect((await A1.post('/api/clients', { ...body, stir: '402000002' })).status).toBe(403);
  });

  it("YaTT: faqat applies_to_yatt hisobotlari chiqadi (boshlang'ich: AOS), qolgani X", async () => {
    const r = await L.post('/api/clients', { stir: '402000004', name: 'YATT TADBIRKOR', taxType: 'YATT', status: 'ACTIVE' });
    expect(r.status).toBe(201);
    expect(r.body.taxType).toBe('YATT');
    const g = await L.get('/api/monthly-grid?search=402000004&taxType=YATT');
    const cols = Object.fromEntries(g.body.columns.map((c: any) => [c.code, c.reportTypeId]));
    const cells = g.body.rows[0].cells;
    expect(['0', '!']).toContain(cells[cols.AOS].state);
    for (const code of ['QQS', 'JSHDS', 'TOLOV_MANBAI', 'INPS']) expect(cells[cols[code]].state).toBe('X');
  });

  it("Buxgalter ishlari belgisi: yoqilsa joriy oy ishlari chiqadi, o'chirilsa ochiq ishlar bekor; faqat rahbar", async () => {
    const id = (await L.post('/api/clients', { stir: '402000006', name: 'TOGGLE MCHJ', taxType: 'QQS', status: 'ACTIVE' })).body.id;
    // Buxgalter — o'z mijozida ham (rahbar maydoni) yo'q
    await L.patch(`/api/clients/${id}`, { accountantId: team.acc1 });
    expect((await A1.patch(`/api/clients/${id}`, { inWorks: true })).status).toBe(403);

    const on = await L.patch(`/api/clients/${id}`, { inWorks: true });
    expect(on.status).toBe(200);
    expect(on.body.inWorks).toBe(true);
    expect(await openRoutine(id)).toBeGreaterThan(0);
    expect((await L.get('/api/works?search=402000006')).body.items).toHaveLength(1);

    expect((await L.patch(`/api/clients/${id}`, { inWorks: false })).body.inWorks).toBe(false);
    expect(await openRoutine(id)).toBe(0);
    expect((await L.get('/api/works?search=402000006')).body.items).toHaveLength(0);
    expect((await L.get('/api/monthly-grid?search=402000006')).body.rows).toHaveLength(1); // hisobotda qoladi
    const log = await q(pool, `SELECT before, after FROM audit_log WHERE client_id = $1 AND entity = 'client' AND action = 'UPDATE' AND after ? 'inWorks' ORDER BY id`, [id]);
    expect(log.map((x: any) => x.after.inWorks)).toEqual([true, false]);
  });

  it("ro'yxat: section filtri va yorliqlar soni; buxgalterga faqat o'z mijozlari", async () => {
    const r = await L.get('/api/clients?section=ALL&search=4020000&pageSize=100');
    expect(r.status).toBe(200);
    expect(r.body.items.every((c: any) => c.inReports)).toBe(true);
    const n = r.body.sections;
    expect(n.ALL).toBe(r.body.total);
    expect(n.WORKS + n.REPORTS_ONLY).toBe(n.ALL);
    const works = await L.get('/api/clients?section=WORKS&search=4020000&pageSize=100');
    expect(works.body.items.map((c: any) => c.stir)).toContain('402000005');
    expect(works.body.items.every((c: any) => c.inWorks)).toBe(true);
    expect(works.body.total).toBe(n.WORKS);
    const mine = await A1.get('/api/clients?section=ALL&search=4020000&pageSize=100');
    expect(mine.body.items.map((c: any) => c.stir)).toEqual(['402000006']);
    expect(mine.body.items[0]).not.toHaveProperty('monthlyFee', expect.anything());
    // section'siz eski chaqiruvlar (vazifa dialogi, audit) o'zgarmaydi
    expect((await L.get('/api/clients?search=402000001')).body).not.toHaveProperty('sections', expect.anything());
  });

  it("shartnoma tugadi: ikkala jadvaldan chiqadi, ochiq vazifalar bekor, bajarilgani qoladi; qaytarilsa — faqat hisobotga", async () => {
    const body = { stir: '402000003', name: 'KETADI MCHJ', taxType: 'AOS', status: 'ACTIVE', inWorks: true };
    const id = (await L.post('/api/clients', body)).body.id;
    expect(await openRoutine(id)).toBeGreaterThan(0);
    const [done] = await q(pool, `SELECT id FROM task WHERE client_id = $1 AND kind = 'REPORT' ORDER BY id LIMIT 1`, [id]);
    await pool.query(`UPDATE task SET status = 'DONE', done_at = now() WHERE id = $1`, [done.id]);

    expect((await A1.post(`/api/clients/${id}/end-contract`)).status).toBe(403);
    const end = await L.post(`/api/clients/${id}/end-contract`);
    expect(end.status).toBe(200);
    expect(end.body.cancelled).toBeGreaterThan(0);
    expect((await L.get('/api/monthly-grid?search=402000003')).body.rows).toHaveLength(0);
    expect((await L.get('/api/works?search=402000003')).body.items).toHaveLength(0);
    expect(await sections(id)).toEqual({ in_reports: false, in_works: false });
    expect((await one(pool, `SELECT count(*)::int AS n FROM task WHERE client_id = $1 AND status IN ('TODO', 'IN_PROGRESS', 'WAITING_CLIENT')`, [id])).n).toBe(0);
    expect((await one(pool, 'SELECT status FROM task WHERE id = $1', [done.id])).status).toBe('DONE');
    expect((await one(pool, `SELECT count(*)::int AS n FROM audit_log WHERE client_id = $1 AND action = 'CONTRACT_ENDED'`, [id])).n).toBe(1);
    expect((await L.post(`/api/clients/${id}/end-contract`)).status).toBe(404);

    // «Shartnoma tugagan» yorlig'ida; yangi mijoz sifatida qayta yaratilmaydi; Buxgalter ishlariga to'g'ridan-to'g'ri qo'yib bo'lmaydi
    expect((await L.get('/api/clients?section=ENDED&search=402000003')).body.items.map((c: any) => c.id)).toEqual([id]);
    expect((await L.post('/api/clients', body)).body.details).toEqual({ clientId: id, ended: true });
    expect((await L.patch(`/api/clients/${id}`, { inWorks: true })).status).toBe(409);

    expect((await A1.post(`/api/clients/${id}/restore`)).status).toBe(403);
    const back = await L.post(`/api/clients/${id}/restore`);
    expect(back.body).toMatchObject({ inReports: true, inWorks: false });
    expect((await L.get('/api/monthly-grid?search=402000003')).body.rows).toHaveLength(1);
    expect((await one(pool, `SELECT count(*)::int AS n FROM task WHERE client_id = $1 AND kind = 'REPORT' AND status = 'TODO'`, [id])).n).toBeGreaterThan(0);
    expect((await L.post(`/api/clients/${id}/restore`)).status).toBe(404);
  });

  it("o'chirish: faqat shartnomasi tugagan mijoz; hech qayerda ko'rinmaydi, STIR bo'shaydi, bajarilgan vazifa qoladi", async () => {
    const body = { stir: '402000007', name: "O'CHADI MCHJ", taxType: 'AOS', status: 'ACTIVE', inWorks: true };
    const id = (await L.post('/api/clients', body)).body.id;
    const [done] = await q(pool, `SELECT id FROM task WHERE client_id = $1 AND kind = 'REPORT' ORDER BY id LIMIT 1`, [id]);
    await pool.query(`UPDATE task SET status = 'DONE', done_at = now() WHERE id = $1`, [done.id]);

    expect((await L.del(`/api/clients/${id}`)).body.code).toBe('CLIENT_NOT_ENDED'); // avval shartnoma tugaydi
    await L.post(`/api/clients/${id}/end-contract`);
    expect((await A1.del(`/api/clients/${id}`)).status).toBe(403);
    expect((await L.del(`/api/clients/${id}`)).status).toBe(204);

    expect((await L.get('/api/clients?section=ENDED&search=402000007')).body.items).toHaveLength(0);
    expect((await L.get(`/api/clients?section=ENDED&search=${encodeURIComponent("O'CHADI")}`)).body.items).toHaveLength(0);
    expect((await L.get(`/api/clients/${id}`)).status).toBe(404);
    expect((await L.post(`/api/clients/${id}/restore`)).status).toBe(404);
    expect((await L.del(`/api/clients/${id}`)).status).toBe(404);
    expect((await one(pool, 'SELECT status FROM task WHERE id = $1', [done.id])).status).toBe('DONE');
    expect((await one(pool, `SELECT before FROM audit_log WHERE client_id = $1 AND action = 'CLIENT_DELETED'`, [id])).before).toMatchObject({ stir: '402000007' });
    // Shu STIR bilan qayta qo'shilsa — yangi mijoz
    const again = await L.post('/api/clients', body);
    expect(again.status).toBe(201);
    expect(again.body.id).not.toBe(id);
  });

  it("bazadagi qoida: Buxgalter ishlaridagi mijoz hisobotdan chiqarib bo'lmaydi", async () => {
    await expect(pool.query(`UPDATE client SET in_reports = false WHERE stir = '402000005'`)).rejects.toThrow(/ck_client_works_in_reports/);
  });
});

describe('shoshilinch vazifa va dashboard', () => {
  it('taklif: eng kam ochiq vazifali birinchi', async () => {
    const r = await L.get('/api/tasks/urgent/suggest-assignee');
    const counts = r.body.map((x: any) => x.openCount);
    expect([...counts].sort((a, b) => a - b)).toEqual(counts);
  });

  it('shoshilinch: default muddat bugun 18:00, buxgalterga darhol xabar', async () => {
    const r = await L.post('/api/tasks/urgent', { clientId: aosClient, text: 'Bank ko\'chirmasi', assigneeId: team.acc1 });
    expect(r.status).toBe(201);
    const due = await one(pool, `SELECT to_char(due_at, 'HH24:MI') AS t, due_at::date = current_date AS today FROM task WHERE id = $1`, [r.body.id]);
    expect(due).toEqual({ t: '18:00', today: true });
    await dispatchDue(async () => undefined);
    const n = await A1.get('/api/notifications');
    expect(n.body.items[0].kind).toBe('URGENT_TASK');
    expect((await A1.post('/api/tasks/urgent', { clientId: aosClient, text: 'x', assigneeId: team.acc1 })).status).toBe(403);
  });

  it('dashboard raqamlari bazaga mos', async () => {
    const d = await L.get('/api/dashboard/clients');
    // Buxgalter biriktirilmagan mijoz dashboard natijalariga kirmaydi (rahbar qarori)
    const db = await one(
      pool,
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE t.status = 'DONE')::int AS done
       FROM task t JOIN client c ON c.id = t.client_id
       WHERE t.period = date_trunc('month', now())::date AND t.status <> 'CANCELLED' AND c.accountant_id IS NOT NULL`,
    );
    expect(d.body.summary.tasksTotal).toBe(db.total);
    expect(d.body.summary.tasksDone).toBe(db.done);
    // Kechikish barcha oylar bo'yicha (ro'yxat sarlavhasi), "Vazifalar" kartasi — faqat joriy oy
    const od = await one(
      pool,
      `SELECT count(*)::int AS n, count(*) FILTER (WHERE t.period = date_trunc('month', now())::date)::int AS month
       FROM task t JOIN client c ON c.id = t.client_id
       WHERE t.status IN ('TODO','IN_PROGRESS','WAITING_CLIENT') AND t.due_at < now() AND c.accountant_id IS NOT NULL`,
    );
    expect(d.body.summary.tasksOverdue).toBe(od.n);
    expect(d.body.summary.tasksOverdueMonth).toBe(od.month);
    expect(d.body.summary.withTasks).toBe(d.body.clients.filter((c: any) => c.state !== 'NONE').length);
    expect(d.body.clients.every((c: any) => c.accountantId)).toBe(true);
    expect(d.body.unassignedClients.every((c: any) => !c.accountantId)).toBe(true);
    const a =await L.get('/api/dashboard/accountants');
    const acc1 = a.body.accountants.find((x: any) => x.id === team.acc1);
    const open = await one(
      pool,
      `SELECT count(*)::int AS n FROM task t JOIN client c ON c.id = t.client_id
       WHERE t.assignee_id = $1 AND t.status IN ('TODO','IN_PROGRESS','WAITING_CLIENT') AND c.accountant_id IS NOT NULL`,
      [team.acc1],
    );
    expect(acc1.openTasks).toBe(open.n);
    expect((await A1.get('/api/dashboard/clients')).status).toBe(403);
  });

  it("Jarayonda / Mijozdan kutilmoqda: boshqa oy davridagi (shoshilinch) vazifa ham sanaladi", async () => {
    // Dashboard belgilanadigan oyni so'raydi (noyabrda oktyabr); shoshilinch vazifa joriy oy davrida
    const prevMonth = (await one(pool, `SELECT to_char(date_trunc('month', now()) - interval '1 month', 'YYYY-MM') AS m`)).m;
    const sum = (d: any, k: string) => d.clients.reduce((n: number, c: any) => n + c[k], 0);
    const before = (await L.get(`/api/dashboard/clients?month=${prevMonth}`)).body;
    const u1 = (await L.post('/api/tasks/urgent', { clientId: aosClient, text: 'Jarayon testi', assigneeId: team.acc1 })).body.id;
    const u2 = (await L.post('/api/tasks/urgent', { clientId: aosClient, text: 'Kutish testi', assigneeId: team.acc1 })).body.id;
    expect((await A1.patch(`/api/tasks/${u1}/status`, { status: 'IN_PROGRESS' })).status).toBe(200);
    expect((await A1.patch(`/api/tasks/${u2}/status`, { status: 'WAITING_CLIENT' })).status).toBe(200);

    const after = (await L.get(`/api/dashboard/clients?month=${prevMonth}`)).body;
    expect(sum(after, 'inProgress')).toBe(sum(before, 'inProgress') + 1);
    expect(sum(after, 'waiting')).toBe(sum(before, 'waiting') + 1);
    // Oy jamisi va "Bajarilishi kerak" tanlangan oy bo'yicha qoladi
    expect(after.summary.tasksTotal).toBe(before.summary.tasksTotal);
    expect(sum(after, 'todo')).toBe(sum(before, 'todo'));
    const db = await one(
      pool,
      `SELECT count(*) FILTER (WHERE t.status = 'IN_PROGRESS')::int AS ip, count(*) FILTER (WHERE t.status = 'WAITING_CLIENT')::int AS w
       FROM task t JOIN client c ON c.id = t.client_id WHERE c.accountant_id IS NOT NULL AND c.status <> 'ARCHIVED'`,
    );
    expect(sum(after, 'inProgress')).toBe(db.ip);
    expect(sum(after, 'waiting')).toBe(db.w);
    await L.del(`/api/tasks/${u1}`);
    await L.del(`/api/tasks/${u2}`);
  });

  it("buxgalter biriktirilmagan mijoz dashboard hisobiga kirmaydi, faqat unassignedClients'da", async () => {
    const before = (await L.get('/api/dashboard/clients')).body;
    const accBefore = (await L.get('/api/dashboard/accountants')).body.accountants.find((x: any) => x.id === team.acc1);
    // Biriktirilmagan mijoz + unga muddati o'tgan shoshilinch vazifa (acc1 bajaruvchi)
    const c = await L.post('/api/clients', { stir: '309900001', name: 'BIRIKTIRILMAGAN MCHJ', taxType: 'AOS', inWorks: true });
    expect(c.body.accountantId).toBeNull();
    await L.post('/api/tasks/urgent', { clientId: c.body.id, text: 'Eski ish', assigneeId: team.acc1, dueAt: new Date(Date.now() - 3600_000).toISOString() });

    const after = (await L.get('/api/dashboard/clients')).body;
    expect(after.clients.map((x: any) => x.clientId)).not.toContain(c.body.id);
    expect(after.unassignedClients.map((x: any) => x.clientId)).toContain(c.body.id);
    expect(after.summary.clients).toBe(before.summary.clients);
    expect(after.summary.tasksTotal).toBe(before.summary.tasksTotal);
    expect(after.summary.tasksOverdue).toBe(before.summary.tasksOverdue);
    expect(after.overdueTasks.map((x: any) => x.clientId)).not.toContain(c.body.id);
    const accAfter = (await L.get('/api/dashboard/accountants')).body.accountants.find((x: any) => x.id === team.acc1);
    expect(accAfter.openTasks).toBe(accBefore.openTasks);
    expect(accAfter.overdue).toBe(accBefore.overdue);

    // Buxgalter biriktirilgach hisobga qaytadi
    await L.patch(`/api/clients/${c.body.id}`, { accountantId: team.acc2 });
    const assigned = (await L.get('/api/dashboard/clients')).body;
    expect(assigned.clients.map((x: any) => x.clientId)).toContain(c.body.id);
    expect(assigned.summary.tasksOverdue).toBe(before.summary.tasksOverdue + 1);
  });

  it('audit: rahbar ko\'radi, mijoz bo\'yicha filtr', async () => {
    const r = await L.get(`/api/audit?clientId=${aosClient}`);
    expect(r.body.total).toBeGreaterThan(0);
    expect(r.body.items.every((x: any) => x.clientId === aosClient)).toBe(true);
  });
});
