import { beforeAll, describe, expect, it, vi } from 'vitest';

// SSE o'rniga: hammaga ketgan hodisalar yoziladi
const broadcast: { event: string; data: unknown }[] = [];
vi.mock('../src/modules/events', async (orig) => ({
  ...(await orig<typeof import('../src/modules/events')>()),
  emitToAll: vi.fn((event: string, data: unknown) => broadcast.push({ event, data })),
}));
import { api, createUser, one, pool, resetDb, seedTeam, token } from './helpers';

let leader: ReturnType<typeof api>;
let acc: ReturnType<typeof api>;
let op: ReturnType<typeof api>;

beforeAll(async () => {
  await resetDb();
  await seedTeam();
  await createUser('op', 'OPERATOR', 'Operator');
  leader = api(await token('leader'));
  acc = api(await token('acc1'));
  op = api(await token('op'));
});

describe("Ko'rinish (qor effekti) — firma bo'yicha bitta sozlama", () => {
  it("standart qiymat; hamma rol o'qiydi (operator ham)", async () => {
    for (const who of [leader, acc, op])
      expect((await who.get('/api/appearance').expect(200)).body).toEqual({ snow: true, snowOverCards: true });
  });

  it("faqat rahbar o'zgartiradi; o'zgarish hammaga SSE bilan, audit'da", async () => {
    await acc.put('/api/appearance', { snow: false }).expect(403);
    await op.put('/api/appearance', { snow: false }).expect(403);
    expect(broadcast).toHaveLength(0);

    const r = await leader.put('/api/appearance', { snow: false }).expect(200);
    expect(r.body).toEqual({ snow: false, snowOverCards: true });
    expect(broadcast).toEqual([{ event: 'appearance', data: { snow: false, snowOverCards: true } }]);
    expect((await op.get('/api/appearance').expect(200)).body).toEqual({ snow: false, snowOverCards: true });

    // Qisman yangilash: boshqa maydon saqlanadi
    await leader.put('/api/appearance', { snowOverCards: false }).expect(200);
    expect((await acc.get('/api/appearance').expect(200)).body).toEqual({ snow: false, snowOverCards: false });

    await leader.put('/api/appearance', { snow: 'yes' }).expect(400);
    const a = await one(pool, `SELECT before, after FROM audit_log WHERE entity = 'setting' AND entity_id = 'appearance' ORDER BY id LIMIT 1`);
    expect(a).toMatchObject({ before: { snow: true }, after: { snow: false } });
  });
});
