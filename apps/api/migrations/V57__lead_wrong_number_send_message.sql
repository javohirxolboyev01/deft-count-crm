-- «Yangi mijozlar»: ikkita yangi qo'ng'iroq natijasi (rahbar so'rovi 2026-12-08).
--   WRONG_NUMBER  «Noto'g'ri raqam»  — yopiq: bu raqamga boshqa qo'ng'iroq qilinmaydi, «Bugun qo'ng'iroq»dan chiqadi.
--                                       Operator to'g'ri raqam topsa, firma oynasida raqamni tuzatib yangi natija yozadi.
--   SEND_MESSAGE  «Xabar yuborish»   — ochiq: firma ma'lumotni xabar qilib yuborishni so'radi; operator yuboradi va
--                                       keyingi qo'ng'iroq kuni (standart ertaga) qayta bog'lanadi.
-- TODO(tasdiqlash): Noto'g'ri raqam — yopiq holat, Xabar yuborish — ochiq holat (kun ixtiyoriy) deb olingan.

ALTER TABLE lead DROP CONSTRAINT lead_status_check;
ALTER TABLE lead ADD CONSTRAINT lead_status_check CHECK (status IN
  ('NEW', 'NO_ANSWER', 'CALL_LATER', 'MEETING', 'SEND_MESSAGE', 'HAS_ACCOUNTANT', 'REJECTED', 'WRONG_NUMBER', 'WON', 'CONVERTED'));

ALTER TABLE lead_call DROP CONSTRAINT lead_call_result_check;
ALTER TABLE lead_call ADD CONSTRAINT lead_call_result_check CHECK (result IN
  ('NO_ANSWER', 'CALL_LATER', 'MEETING', 'SEND_MESSAGE', 'HAS_ACCOUNTANT', 'REJECTED', 'WRONG_NUMBER', 'WON'));
