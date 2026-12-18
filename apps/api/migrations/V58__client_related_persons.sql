-- Mijoz kartasida «Aloqador shaxslar» (rahbar so'rovi 2026-12-18): ijarachi (arendator) va boshqa aloqador shaxslar —
-- ism (kimligi) + telefon, soni cheklanmaydi. Mas'ul shaxslardan alohida ro'yxat.
-- Qaror: alohida jadval emas, JSONB massiv [{ "name": "...", "phone": "..." }] — faqat karta bilan birga o'qiladi/yoziladi,
-- o'zgarishi client UPDATE audit'iga (before/after) tushadi.
-- TODO(tasdiqlash): aloqador shaxs telefonlari qo'ng'iroqlar jurnali/jonli qo'ng'iroqda mijozga bog'lanmaydi (fn_phone_keys faqat client.phone).

ALTER TABLE client ADD COLUMN related_persons jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE client ADD CONSTRAINT ck_client_related_persons_array CHECK (jsonb_typeof(related_persons) = 'array');
