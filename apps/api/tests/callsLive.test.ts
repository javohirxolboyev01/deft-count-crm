import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';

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
    `INSERT INTO client (stir, name, name_normalized, phone, accountant_id, status)
     VALUES ('300000001', 'ALFA MCHJ', 'alfa mchj', '+998 90 123-45-67', $1, 'ACTIVE') RETURNING id`,
    [team.acc1],
  ))!.id;
  leadId = (await one(
    pool,
    `INSERT INTO lead (stir, name, name_normalized, phone) VALUES ('400000001', 'BETA', 'beta', '+998977778899') RETURNING id`,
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
    expect(leader[0].data.client).toEqual({ id: clientId, name: 'ALFA MCHJ', accountantName: 'Aziza', canOpen: true });
    expect(to(team.acc1, 'call-ring')[0].data.client).toMatchObject({ id: clientId, canOpen: true });
    // Boshqa buxgalterning mijozi: nomi ko'rinadi, kartasi ochilmaydi
    expect(to(team.acc2, 'call-ring')[0].data.client).toEqual({ id: clientId, name: 'ALFA MCHJ', accountantName: 'Aziza', canOpen: false });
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

  it("lead: operatorga ko'rinadi, buxgalterga yo'q", async () => {
    await live({ event: 'RING', callId: 'c2', number: '977778899', exts: ['300', '101'] }).expect(200);
    expect(to(op, 'call-ring')[0].data.lead).toEqual({ id: leadId, name: 'BETA', status: 'NEW' });
    expect(to(team.leader, 'call-ring')[0].data.lead?.id).toBe(leadId);
    expect(to(team.acc1, 'call-ring')[0].data.lead).toBeNull();
  });

  it("noma'lum raqam — faqat raqam; ichki qo'ng'iroq e'tiborsiz", async () => {
    await live({ event: 'RING', callId: 'c3', number: '998935550000', exts: ['101'] }).expect(200);
    expect(to(team.acc1, 'call-ring')[0].data).toMatchObject({ number: '998935550000', client: null, lead: null });
    const r = await live({ event: 'RING', callId: 'c4', number: '102', exts: ['101'] }).expect(200);
    expect(r.body).toEqual({ ignored: true });
    expect(sent.filter((s) => s.data.callId === 'c4')).toHaveLength(0);
  });
});
