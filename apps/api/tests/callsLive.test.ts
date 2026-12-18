import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { contactForNumber } from '../src/modules/calls';

// SSE o'rniga: kimga qaysi hodisa ketgani yoziladi
const sent: { userId: number; event: string; data: any }[] = [];
vi.mock('../src/modules/events', async (orig) => ({
  ...(await orig<typeof import('../src/modules/events')>()),
  emitToUser: vi.fn((userId: number, event: string, data: unknown) => sent.push({ userId, event, data })),
  emitToUsers: vi.fn((ids: Iterable<number>, event: string, data: unknown) => {
    for (const userId of ids) sent.push({ userId, event, data });
  }),
}));
import { app, createUser, one, pool, resetDb, seedTeam } from './helpers';

const TOKEN = 'test-pbx-token-0123456789abcdef-0123456789';
let team: Awaited<ReturnType<typeof seedTeam>>;
let op: number;
let clientId: number;
let leadId: number;

const live = (body: object, tok = TOKEN) =>
  request(app).post('/api/calls/live').set('Authorization', `Bearer ${tok}`).send(body);
const to = (userId: number, event?: string) => sent.filter((s) => s.userId === userId && (!event || s.event === event));

beforeAll(async () => {
  config.pbx.ingestToken = TOKEN;
  await resetDb();
  team = await seedTeam();
  op = await createUser('op', 'OPERATOR', 'Operator');
  await pool.query(`UPDATE app_user SET phone_ext = '101' WHERE id = $1`, [team.acc1]);
  await pool.query(`UPDATE app_user SET phone_ext = '102' WHERE id = $1`, [team.acc2]);
  await pool.query(`UPDATE app_user SET phone_ext = '300' WHERE id = $1`, [op]);
  clientId = (await one(
    pool,
    `INSERT INTO client (stir, name, name_normalized, contact_person, phone, accountant_id, status, related_persons)
     VALUES ('300000001', 'ALFA MCHJ', 'alfa mchj', 'Karimov Anvar, Saidova Dilnoza', '+998 90 123-45-67, +998 93 555-66-77', $1, 'ACTIVE',
             '[{"name": "Arendator — Ali aka", "phone": "+998 99 111-22-33"}]') RETURNING id`,
    [team.acc1],
  ))!.id;
  leadId = (await one(
    pool,
    `INSERT INTO lead (stir, name, name_normalized, phone, director) VALUES ('400000001', 'BETA', 'beta', '+998977778899', 'Valiyev Ali') RETURNING id`,
  ))!.id;
});

beforeEach(() => {
  sent.length = 0;
});

describe("Jonli kiruvchi qo'ng'iroq (/api/calls/live)", () => {
  it('token majburiy', async () => {
    await live({ event: 'RING', callId: 'x', number: '998901234567', exts: ['101'] }, 'bad').expect(401);
    expect(sent).toHaveLength(0);
  });

  it("mijoz: jiringlagan xodim va rahbarga; nom hammaga, kartani faqat ko'ra oladigan ochadi", async () => {
    await live({ event: 'RING', callId: 'c1', number: '+998901234567', exts: ['101', '102'] }).expect(200);
    const leader = to(team.leader, 'call-ring');
    expect(leader).toHaveLength(1);
    expect(leader[0].data.client).toEqual({
      id: clientId,
      name: 'ALFA MCHJ',
      contactPerson: 'Karimov Anvar',
      relatedPerson: null,
      accountantName: 'Aziza',
      canOpen: true,
    });
    expect(to(team.acc1, 'call-ring')[0].data.client).toMatchObject({ id: clientId, canOpen: true });
    // Boshqa buxgalterning mijozi: nomi ko'rinadi, kartasi ochilmaydi
    expect(to(team.acc2, 'call-ring')[0].data.client).toEqual({
      id: clientId,
      name: 'ALFA MCHJ',
      contactPerson: 'Karimov Anvar',
      relatedPerson: null,
      accountantName: 'Aziza',
      canOpen: false,
    });
    expect(to(op)).toHaveLength(0);

    // Ring group: takroriy RING qayta yuborilmaydi
    await live({ event: 'RING', callId: 'c1', number: '+998901234567', exts: ['101'] }).expect(200);
    expect(to(team.acc1, 'call-ring')).toHaveLength(1);

    await live({ event: 'ANSWER', callId: 'c1', exts: ['101'] }).expect(200);
    expect(to(team.leader, 'call-answered')[0].data).toEqual({ callId: 'c1', userId: team.acc1, userName: 'Aziza' });
    await live({ event: 'END', callId: 'c1' }).expect(200);
    expect(to(team.acc2, 'call-end')).toHaveLength(1);
    // Tugagan qo'ng'iroq unutiladi
    expect((await live({ event: 'END', callId: 'c1' }).expect(200)).body).toEqual({ ignored: true });
  });

  it("aloqador shaxs raqami: mijoz topiladi, mas'ul shaxs o'rniga aloqador shaxs ismi", async () => {
    await live({ event: 'RING', callId: 'c7', number: '+998991112233', exts: ['101'] }).expect(200);
    expect(to(team.acc1, 'call-ring')[0].data.client).toMatchObject({
      id: clientId,
      contactPerson: null,
      relatedPerson: 'Arendator — Ali aka',
      canOpen: true,
    });
    await live({ event: 'END', callId: 'c7' }).expect(200);
  });

  it("oxirgi qo'ng'iroqlar: aloqador shaxs raqami ham kompaniyaniki, ko'pi bilan 3 ta, yangisi birinchi", async () => {
    for (const [i, num] of ['991112233', '901234567', '935556677', '901234567'].entries())
      await pool.query(
        `INSERT INTO call_log (source_key, uniqueid, direction, external_number, started_at, billsec, disposition, raw)
         VALUES ($1, $1, 'IN', $2, $3, 10, 'ANSWERED', '{}')`,
        [`r${i}`, num, `2026-12-1${i}T10:00:00Z`],
      );
    await live({ event: 'RING', callId: 'c8', number: '+998901234567', exts: ['101'] }).expect(200);
    const calls = to(team.acc1, 'call-ring')[0].data.lastCalls as { at: string }[];
    expect(calls.map((c) => c.at)).toEqual(['2026-12-13T10:00:00.000Z', '2026-12-12T10:00:00.000Z', '2026-12-11T10:00:00.000Z']);
    sent.length = 0;
    await pool.query(`DELETE FROM call_log WHERE source_key IN ('r1', 'r2', 'r3')`);
    await live({ event: 'RING', callId: 'c9', number: '+998901234567', exts: ['101'] }).expect(200);
    expect(to(team.acc1, 'call-ring')[0].data.lastCalls).toMatchObject([{ at: '2026-12-10T10:00:00.000Z' }]);
    await pool.query(`DELETE FROM call_log`);
    await live({ event: 'END', callId: 'c8' }).expect(200);
    await live({ event: 'END', callId: 'c9' }).expect(200);
  });

  it("lead: operatorga ko'rinadi, buxgalterga yo'q", async () => {
    await live({ event: 'RING', callId: 'c2', number: '977778899', exts: ['300', '101'] }).expect(200);
    expect(to(op, 'call-ring')[0].data.lead).toEqual({ id: leadId, name: 'BETA', status: 'NEW', director: 'Valiyev Ali' });
    expect(to(team.leader, 'call-ring')[0].data.lead?.id).toBe(leadId);
    expect(to(team.acc1, 'call-ring')[0].data.lead).toBeNull();
  });

  it("oxirgi qo'ng'iroq: mijozning istalgan raqami, joriy qo'ng'iroqsiz, ring group'da javob berilgani", async () => {
    // Mijozning boshqa raqamidan (935556677) chiquvchi va undan oldingi javobsiz; joriy qo'ng'iroq (c5) — chiqmasin
    const ins = (key: string, uid: string, dir: string, num: string, at: string, disp: string, billsec: number, userId: number | null) =>
      pool.query(
        `INSERT INTO call_log (source_key, uniqueid, direction, external_number, user_id, started_at, billsec, disposition, raw)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, '{}')`,
        [key, uid, dir, num, userId, at, billsec, disp],
      );
    await ins('k1', 'u1', 'IN', '901234567', '2026-12-10T09:00:00Z', 'NO ANSWER', 0, null);
    await ins('k2', 'u2', 'OUT', '935556677', '2026-12-15T10:00:00Z', 'NO ANSWER', 0, team.acc2);
    await ins('k3', 'u2', 'OUT', '935556677', '2026-12-15T10:00:00Z', 'ANSWERED', 192, team.acc1);
    await ins('k4', 'c5', 'IN', '901234567', '2026-12-16T10:00:00Z', 'ANSWERED', 5, team.acc1);
    await ins('k5', 'u9', 'INTERNAL', '901234567', '2026-12-16T11:00:00Z', 'ANSWERED', 5, team.acc1);
    await live({ event: 'RING', callId: 'c5', number: '+998901234567', exts: ['102'] }).expect(200);
    const want = [
      { at: '2026-12-15T10:00:00.000Z', direction: 'OUT', disposition: 'ANSWERED', billsec: 192, userName: 'Aziza' },
      { at: '2026-12-10T09:00:00.000Z', direction: 'IN', disposition: 'NO ANSWER', billsec: 0, userName: null },
    ];
    expect(to(team.acc2, 'call-ring')[0].data.lastCalls).toEqual(want);
    expect(to(team.leader, 'call-ring')[0].data.lastCalls).toEqual(want);
    // Noma'lum raqam: faqat rahbarga
    await ins('k6', 'u6', 'IN', '935550000', '2026-12-14T10:00:00Z', 'ANSWERED', 30, team.acc1);
    await live({ event: 'RING', callId: 'c6', number: '998935550000', exts: ['102'] }).expect(200);
    const last = (id: number) => sent.find((x) => x.userId === id && x.data.callId === 'c6')!.data.lastCalls;
    expect(last(team.leader)).toMatchObject([{ billsec: 30 }]);
    expect(last(team.acc2)).toEqual([]);
    await pool.query(`DELETE FROM call_log`);
  });

  it("noma'lum raqam — faqat raqam; ichki qo'ng'iroq e'tiborsiz", async () => {
    await live({ event: 'RING', callId: 'c3', number: '998935550000', exts: ['101'] }).expect(200);
    expect(to(team.acc1, 'call-ring')[0].data).toMatchObject({ number: '998935550000', client: null, lead: null });
    const r = await live({ event: 'RING', callId: 'c4', number: '102', exts: ['101'] }).expect(200);
    expect(r.body).toEqual({ ignored: true });
    expect(sent.filter((s) => s.data.callId === 'c4')).toHaveLength(0);
  });
});

describe("contactForNumber: qo'ng'iroq qilgan raqamning mas'ul shaxsi", () => {
  const contacts = 'Karimov Anvar, Saidova Dilnoza';
  const phones = '+998 90 123-45-67, +998 93 555-66-77';
  it("tartib bo'yicha juftlanadi", () => {
    expect(contactForNumber(contacts, phones, '901234567')).toBe('Karimov Anvar');
    expect(contactForNumber(contacts, phones, '935556677')).toBe('Saidova Dilnoza');
  });
  it("mas'ul shaxs bitta bo'lsa — hamma raqam uniki", () => {
    expect(contactForNumber('Karimov Anvar', phones, '935556677')).toBe('Karimov Anvar');
  });
  it("jufti yo'q yoki mas'ul shaxs kiritilmagan — null", () => {
    expect(contactForNumber('Karimov Anvar, Saidova Dilnoza', '901234567, 935556677, 977778899', '977778899')).toBeNull();
    expect(contactForNumber(null, phones, '901234567')).toBeNull();
    expect(contactForNumber('  ', phones, '901234567')).toBeNull();
  });
});
