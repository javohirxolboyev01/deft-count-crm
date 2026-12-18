import { Router } from 'express';
import { z } from 'zod';
import { me, requireAuth, requireLeader } from '../common/auth';
import { audit } from '../common/audit';
import { parse } from '../common/errors';
import { type Db, one, pool, tx } from '../db';
import { emitToAll } from './events';

// Ko'rinish (qor effekti) — firma bo'yicha bitta sozlama (rahbar so'rovi 2026-12-18): rahbar yoqadi/o'chiradi,
// hamma xodimda (operator ham) darhol o'zgaradi (SSE 'appearance'). Oldin har brauzerda alohida (localStorage) edi.
// Shuning uchun /api/settings (operatorga yopiq) emas, alohida router: o'qish — hamma, yozish — faqat rahbar.

export const appearanceSchema = z.object({
  snow: z.boolean(),
  /** Qor kartalar ustidan ham yog'adimi (false — faqat fonda) */
  snowOverCards: z.boolean(),
});
export type Appearance = z.infer<typeof appearanceSchema>;

// TODO(tasdiqlash): standart — yoqilgan, kartalar ustida (avvalgi brauzer standarti bilan bir xil)
const DEFAULTS: Appearance = { snow: true, snowOverCards: true };

export async function getAppearance(db: Db = pool): Promise<Appearance> {
  const r = await one<{ value: Partial<Appearance> }>(db, `SELECT value FROM setting WHERE key = 'appearance'`);
  return { ...DEFAULTS, ...appearanceSchema.partial().parse(r?.value ?? {}) };
}

export const appearanceRouter = Router();
appearanceRouter.use(requireAuth);

appearanceRouter.get('/', async (_req, res) => {
  res.json(await getAppearance());
});

appearanceRouter.put('/', requireLeader, async (req, res) => {
  const u = me(req);
  const patch = parse(appearanceSchema.partial(), req.body);
  const next = await tx(async (db) => {
    const before = await getAppearance(db);
    const after = { ...before, ...patch };
    await db.query(
      `INSERT INTO setting (key, value) VALUES ('appearance', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [JSON.stringify(after)],
    );
    await audit(db, { actorId: u.id, entity: 'setting', entityId: 'appearance', action: 'UPDATE', before, after });
    return after;
  });
  emitToAll('appearance', next);
  res.json(next);
});
