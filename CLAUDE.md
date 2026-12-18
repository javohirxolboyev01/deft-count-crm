# Buxgalteriya firmasi uchun CRM

Buxgalterlar ishini avtomatlashtirish va rahbar nazorati uchun tizim.
Bu fayl loyiha ildizida `CLAUDE.md` nomi bilan turadi. Har bosqichda shu kontekstga tayaning.

## 1. Maqsad

- ~100 mijoz (80 faol, 20 nol hisobot), 7 buxgalter, 3 rahbar.
- Vazifalar (oylik doimiy ishlar + hisobotlar) har oy o'zi yaratiladi.
- Buxgalter "Bajarildi" bosadi, rahbarga bildirishnoma boradi.
- Rahbar kim nima qilayotganini, nima kechikayotganini bir qarashda ko'radi.
- Ma'lumot Excel (.xlsx) importi bilan keladi: «Mijozlar» bo'limidagi bitta "Excel yuklash" (fayl turi sarlavhadan aniqlanadi, V51). Google Sheets sinxron **yo'q** (rahbar qarori, ishlatilmaydi).
- Interfeys tillari: o'zbek (lotin) va rus.
- Barcha sana/vaqt mantiqi: `Asia/Tashkent`.

## 2. Texnologiya (0-bosqichda tanlangan: Node.js varianti)

- Monorepo (npm workspaces): `apps/web`, `apps/api`, `docker-compose.yml`.
- Frontend: React 18, TypeScript, Vite, Tailwind CSS, shadcn uslubidagi lokal komponentlar (`apps/web/src/components/ui`), TanStack Query, react-i18next.
- UI dizayni WinPro admin CRM bilan bir xil: teal brend (`brand-500` #37a0ad), navy (#1a344d) matn, Inter shrifti, `bg-page` foni ustida oq `section-container` bloklar, chap yig'iladigan sidebar, teal sarlavhali jadvallar (`table-head`). Tokenlar `apps/web/tailwind.config.js`, umumiy sinflar `apps/web/src/index.css`da. Neytral rang — `gray-*` (qorong'i rejimda avtomatik aylanadi); `brand-*` aylanmaydi, qorong'i variant `dark:` bilan yoziladi; rangli fon ustidagi oq matn — `text-on-brand`.
- Ochiladigan ro'yxat va sana: native `<select>`/`type="date|month|datetime-local"` ishlatilmaydi — WinPro'dagidek `ui/select.tsx` (`Select`, `options` + `onChange(value)`, `clearable` bo'sh qiymatli filtrlar uchun) va `ui/date-picker.tsx` (`DatePicker` 'yyyy-MM-dd', `MonthPicker` 'yyyy-MM', luxon asosida). Ikkalasi `ui/popover.tsx` orqali body'ga portal qilinadi (jadval/modal overflow kesmasin).
- Backend: Node.js 20+ / Express 5 / TypeScript, PostgreSQL 16, `pg` (toza SQL), Flyway uslubidagi SQL migratsiyalar (`apps/api/migrations/V<n>__<nom>.sql`, checksum bilan), JWT (access + aylanuvchi refresh cookie), zod validatsiya, `node-cron` rejalashtirish.
- ORM ishlatilmaydi: partial unique index, trigger, view va SQL funksiyalar (X qoidasi) to'g'ridan-to'g'ri SQL'da.
- Bildirishnoma: Telegram bot (faqat xodimlarga, long polling) + ilova ichidagi bildirishnoma (SSE).
- Firma Telegram akkaunti (V53): GramJS (`telegram`, MTProto — oddiy Telegram mijozi kabi), serverda bitta ulanish (6.16).
- Import: `.xlsx` (exceljs). Google Sheets API ishlatilmaydi.
- IP telefoniya (V46): ofisdagi Asterisk (LTS, web panelsiz, CDR `cdr_csv` faylga). `apps/pbx-agent` — Python stdlib skripti Asterisk serverida (systemd), `Master.csv` yangi qatorlarini HTTPS bilan `POST /api/calls/ingest` ga yuboradi (`PBX_INGEST_TOKEN`). Asterisk konfiguratsiyasi o'zgarmaydi (istisno: jonli qo'ng'iroq uchun AMI faqat 127.0.0.1 da, faqat o'qish — 6.13), serverda tarmoqqa port ochilmaydi.
- Testlar: vitest + supertest (haqiqiy PostgreSQL test bazasi), Playwright smoke (alohida e2e bazasi).

## 3. Ishlash qoidalari (Claude uchun)

- Kichik, aniq o'zgarishlar: faqat so'ralgan narsani qiling, so'ralmagan funksiya qo'shmang.
- Mavjud kod tuzilmasini saqlang, keraksiz refaktoring qilmang.
- To'liq, ishlaydigan fayllar bering, qisman snippet emas.
- Muhim arxitektura qarorini qisqa izoh bilan (nima uchun) yozing.
- Har bosqich oxirida: ishga tushirish buyrug'i, nimalar tekshirildi, nimalar qolgani.
- Taxmin qilgan joyingizni `TODO(tasdiqlash):` bilan belgilang va oxirida ro'yxat qiling.
- Qo'llangan migratsiyani o'zgartirmang (checksum xatosi beradi): yangi `V<n+1>__...sql` yozing.

## 4. Rollar va ruxsatlar

- **Rahbar (3):** hamma mijoz, hamma vazifa, dashboard, sozlamalar, buxgalter tayinlash, shoshilinch vazifa.
- **Buxgalter (7):** faqat o'ziga biriktirilgan mijozlar va ularning vazifalari. O'z mijozi kartasida (`/clients/:id`) hamma maydonni o'zgartiradi, faqat javobgar buxgalter, holat va oylik to'lov — rahbar (2026-12-17 rahbar qarori; server `ACCOUNTANT_FIELDS`). "Hisobot topshirish" jadvalida ham faqat o'ziga biriktirilgan korxonalarni ko'radi (2026-11-17 rahbar qarori; ekran va Excel serverda cheklangan), lekin faqat ko'radi (katak, holat belgisi, izoh o'zgarmaydi, mijoz kartasiga o'tmaydi).
- **Sotuv operatori (1):** faqat "Yangi mijozlar" (`lead`) bo'limi. Mavjud mijozlar bilan gaplashmaydi, buxgalteriya API'lari unga yopiq (`requireStaff`).
- Ruxsat tekshiruvi **serverda** (frontend yashirishi yetarli emas).

## 5. Ma'lumotlar modeli (asos)

- `user` (role: LEADER | ACCOUNTANT | OPERATOR, til, telegram_chat_id)
- `lead` (operator bazasi, `client`dan alohida): stir (unique), name, director, phone, address, registered_at, status (NEW | NO_ANSWER | CALL_LATER | MEETING | SEND_MESSAGE | HAS_ACCOUNTANT | REJECTED | WRONG_NUMBER | WON | CONVERTED), next_call_date, converted_client_id; `lead_call`: har qo'ng'iroq natijasi + izoh. Rahbar Excel yuklaydi (STIR bo'yicha takror va mavjud mijozlar o'tkaziladi). HAS_ACCOUNTANT/REJECTED/WRONG_NUMBER («Noto'g'ri raqam», V57) — yopiladi; SEND_MESSAGE («Xabar yuborish», V57) — ochiq, keyingi qo'ng'iroq kuni ixtiyoriy (standart ertaga). WON — rahbarga bildirishnoma (`LEAD_WON`), operatorga ko'rinmaydi. Rahbar mijozga aylantiradi (CONVERTED). Qayta qo'ng'iroq eslatmasi faqat ilovada ("Bugun qo'ng'iroq" ro'yxati).
- `client`: stir (unique), name, name_normalized, contact_person, phone, tax_type (AOS | QQS | YATT | NULL = importda tanilmagan, fayldagi matn `tax_type_raw`), tax_type_effective_from, accountant_id, status (ACTIVE | ZERO_REPORT | LIQUIDATING | ARCHIVED), note, in_reports / in_works (qaysi bo'limda, V25 → V51: `in_reports` har doim true, false = shartnoma tugagan; `in_works` — rahbar tanlovi; bazada `ck_client_works_in_reports`: in_works ⇒ in_reports)
- `client_tax_type_history`: client_id, tax_type, effective_from (rejim o'zgarsa hisobotlar shu sanadan almashadi)
- `report_type`: code, name, frequency (MONTHLY | QUARTERLY | YEARLY), due_day, applies_to (AOS/QQS), active, creates_accountant_task (INPS = true, qolganlari = false — rahbar tasdiqlagan), generation_months (Foyda choraklik: 1,4,7,10 — V32, rahbar tasdiqlagan)
- `routine_work_type`: name, order, active (ko'pi bilan 10 ta; boshlang'ich 8 ta)
- `task`: client_id, kind (ROUTINE | REPORT | URGENT | MANUAL), type_id, period (YYYY-MM), title, note, assignee_id, due_at, status (TODO | IN_PROGRESS | WAITING_CLIENT | DONE), done_at, created_by
  - Unique: (client_id, kind, type_id, period) — takroriy generatsiyadan himoya.
- `task_checklist_item`: task_id, text, done
- `time_entry`: task_id, user_id, started_at, ended_at
- `audit_log`: **faqat qo'shiladi** (UPDATE/DELETE yo'q): actor, entity, entity_id, action, before, after, at
- `notification`: user_id, kind, payload, deliver_at, delivered_at, cancelled_at
- `setting`: key/value (urgent shablonlar, va h.k.)
- `chat_message` (V41, V42): sender_id, recipient_id, body, created_at, read_at, edited_at, deleted_at — xodimlar orasidagi 1:1 chat
- `call_log` (V46): source_key (CDR qatori sha1, takrordan himoya), direction (IN | OUT | INTERNAL | UNKNOWN), external_number (oxirgi 9 raqam), ext/user_id, peer_ext/peer_user_id, started_at, billsec, disposition, raw. `app_user.phone_ext` — xodimning ichki raqami (unique)
- `call_recording` (V48): source_path (agent ombordagi yo'l, unique), uniqueid (fayl nomidan → `call_log.uniqueid`), file_name, mime, size_bytes, tg_file_id, tg_chat_id, tg_message_id
- `chat_attachment` (V43): message_id (unique — bitta xabarda bitta fayl), kind (IMAGE | VIDEO | VOICE | VIDEO_NOTE | FILE — V44), waveform (V45, ovozli xabar to'lqini 0..31), mime, file_name, size_bytes, duration_sec, width, height, tg_file_id, tg_file_unique_id, tg_chat_id, tg_message_id

- `task_attachment` (V54, V55): task_id, kind (IMAGE | VIDEO | VOICE | FILE), mime, file_name, size_bytes, duration_sec, width, height, waveform, tg_file_id, tg_file_unique_id, tg_chat_id, tg_message_id, created_by

- `tg_account` (V53, bitta qator): session_enc (GramJS sessiyasi, AES-256-GCM, `CREDENTIALS_KEY`), phone, tg_user_id, display_name, connected_by, connected_at
- `tg_sent_message` (V53): peer_id (Telegram marked id), message_id, user_id — CRM'dan yozilgan xabar muallifi. Xabarlar va fayllar bazada **saqlanmaydi**

## 6. Biznes qoidalari

### 6.1 Mijoz kartasi maydonlari
STIR, korxona nomi, mas'ul shaxs (FISH + telefon), soliq turi, javobgar buxgalter, holati (Faol / Nol hisobot / Tugatilmoqda), soliq turi qachondan yangi, izoh.
Mas'ul shaxs telefoni faqat aloqa ma'lumoti (mijozga avtomatik xabar **yuborilmaydi**). Kartada mas'ul shaxs va telefon soni cheklanmaydi (rahbar qarori 2026-12-17; oldin 5 tadan) — alohida ro'yxatlar, har biri o'z "+ qo'shish" tugmasi bilan; `contact_person` va `phone` vergul bilan saqlanadi (ismda vergul yozilmaydi).
Aloqador shaxslar (V58, rahbar so'rovi 2026-12-18): ijarachi (arendator) va boshqalar — asosiy formadan pastda alohida karta, o'z «Saqlash» tugmasi bilan; har qatorda ism (kimligi) + telefon, soni cheklanmaydi (`client.related_persons` JSONB `[{name, phone}]`, `PATCH relatedPersons`, buxgalter ham o'zgartiradi). Jonli kiruvchi qo'ng'iroqda (6.13) aloqador shaxs raqami ham mijozni topadi — kartada «Aloqador shaxs: ism» (mas'ul shaxs o'rniga); lead'da — direktor. `TODO(tasdiqlash)`: qo'ng'iroqlar jurnalida bu raqamlar mijozga bog'lanmaydi.

### 6.2 Oylik doimiy ishlar (har oyning 1-kuni, faol mijozlarga)
1. INPS hisoboti
2. Ish haqi hisoblash
3. Bank aylanmalarini kiritish
4. Kirim hisobvaraq-fakturalarini kiritish
5. Chiqim hisobvaraq-fakturalarini kiritish
6. Debitor-kreditorlar bilan ishlash
7. Boshqa ishlar (har oy buxgalter o'zi erkin matn yozadi)
8. Oyni yopish

- **Oy joyida, muddat keyingi oyda** (V34/V36, rahbar qarori): oktyabr katagi = oktyabr vazifasi (`task.period` = ish/hisobot oyi), muddati noyabrda. Doimiy ish — keyingi oyning `routine_work_type.due_day`-kuni (sozlamadan): Ish haqi 5, Bank 10, Kirim 15, Chiqim 10, Debitor-kreditor 20, Oyni yopish 20; INPS — hisobot muddati (25); "Boshqa ishlar" — keyingi oy oxiri (`fn_work_due_at`).
- Ishlar soni ko'pi bilan 10; rahbar sozlamada qo'shadi/olib tashlaydi/nomini o'zgartiradi; yangi (yoki qayta yoqilgan) ish **joriy ish oyidan** darhol chiqadi (rahbar qarori): noyabrda qo'shilsa oktyabr va noyabr vazifalari shu zahoti yaratiladi, Buxgalter ishlarida darhol bosiladi.
- Ishni o'chirish (V50, savat tugmasi, tasdiq bilan): vazifasi yo'q ish butunlay o'chiriladi; vazifasi bor ish yumshoq (`deleted_at`) — ro'yxat va jadvaldan yo'qoladi, ochiq vazifalari bekor (`WORK_DELETED`), bajarilganlari tarixda. INPS (hisobot bilan bog'langan) o'chirilmaydi.
- INPS ham "ish", ham "hisobot": **bitta** vazifa (ikki marta yaratilmaydi).
- **Nol hisobot** mijozlarga 8 ta oylik ish chiqmaydi, faqat hisobotlar.
- **Tugatilmoqda** mijozga hisobot vazifasi chiqmaydi.
- Buxgalter ishlari sahifasi oyma-oy (`/api/works?month=`): katakda tanlangan oy ishining holati (✓ / ○ / ! / —), bosilsa shu oy ishi "Bajarildi". Ish oyi bo'yicha: INPS ustunida ham oktyabr = oktyabr vazifasi (muddat 25.11, V36). Vazifasi yo'q tizimgacha bo'lgan oy — rahbar kiritgan boshlang'ich nuqtadan, ketma-ket yopiladi. Rahbar katakni bosib **1 / 0 / X** tanlaydi (V31, `client_routine_cell`, `fn_routine_applicability`): holat (Nol hisobot, Tugatilmoqda) to'smaydi, tanlov keyingi oylarga o'tadi. INPS hisobot bo'limida ham bo'lsa — Hisobot topshirish katagi bilan bitta (V30). Buxgalter o'z ishini bosib "Bajarildi" qiladi.

### 6.3 Hisobotlar (soliq turiga qarab avtomatik)

Muddat — hisobot oyidan **keyingi** oyning shu kuni (oktyabr AOS = 15.11, QQS = 20.11, V36); rahbar sozlamadan o'zgartiradi. Yillik hisobotlar: `report_type.due_month_offset` = 15 (dekabr + 15 oy = ikkinchi yilning marti, 1-kun; V38, rahbar qarori). Dividend, Norezident foyda, Norezident QQS — faqat QQS to'lovchilar (V38). Qayta ochilgan vazifa muddati qoidadan qayta hisoblanadi (`fn_task_rule_due_at`, V37).

| Hisobot | Davr | Muddat | AOS | QQS |
|---|---|---|---|---|
| JShDS | oylik | 15-sana | ha | ha |
| To'lov manbaidan ushlanadigan soliq | oylik | 15-sana | ha | ha |
| AOS | oylik | 15-sana | ha | yo'q |
| QQS | oylik | 20-sana | yo'q | ha |
| INPS | oylik | 25-sana (V34, rahbar qarori) | ha | ha |
| Poruchenya JShDS (to'lov topshiriqnomasi) | oylik, hamma mijoz | rahbar sozlamadan kiritadi | ha | ha |
| Foyda solig'i | choraklik (1,4,7,10-oylar), ustun jadvalda har oy — chorak oralig'ida oxirgi chorak vazifasi ko'rinadi (V32) | 20-sana | yo'q | ha |
| Dividend hisoboti | holat bo'yicha: dividend to'langan oydan keyingi oyda | 20-sana (V38, rahbar qarori) | yo'q (V38) | ha |
| Norezident foyda (norezident daromadidan to'lov manbaida ushlanadigan foyda solig'i) | holat bo'yicha: norezidentga daromad to'langan oydan keyingi oyda | 20-sana | yo'q | ha |
| Norezident QQS (chet ellik shaxslardan olingan tovar/xizmat bo'yicha QQS) | holat bo'yicha: chet eldan tovar/xizmat olingan oydan keyingi oyda | 20-sana | yo'q | ha |
| Moliyaviy natijalar (yillik) | yiliga bir marta, hisobot yilining dekabr katagida (V38) | bir yil orqada 1-mart: 2025 yil → 01.03.2027 | ha | ha |
| Buxgalteriya balansi (yillik) | yiliga bir marta, dekabr katagida (V38) | bir yil orqada 1-mart | ha | ha |
| Statistika hisoboti (yillik) | yiliga bir marta, dekabr katagida (V38) | bir yil orqada 1-mart | ha | ha |

#### Asosiy qoida: soliq turi va "X"

Korxonalar 2 sinfga bo'linadi: **QQS to'lovchi** va **AOS to'lovchi**. QQS to'lovchi AOS to'lamaydi.

- Soliq turini **rahbar o'zi tanlaydi** (mijoz kartasida ochiladigan ro'yxat: `QQS`, `AOS` yoki `YaTT` (V33, yakka tartibdagi tadbirkor; `report_type.applies_to_yatt`, boshlang'ich — faqat AOS, haqiqiy jadvaldagi ЯТТ qatorlaridan; `TODO(tasdiqlash)`)). Buxgalter o'z mijozi kartasida ham o'zgartiradi (2026-12-17 rahbar qarori).
- Tanlovga qarab hisobot katakchalari **avtomatik** belgilanadi (boshlang'ich qiymat; rahbar jadvalda istalgan katakni 1/0/X qila oladi — V30, pastda):

| Tanlangan tur | AOS | QQS | Foyda solig'i | Qolgan hisobotlar |
|---|---|---|---|---|
| **AOS** | bor | **X** | **X** | bor |
| **QQS** | **X** | bor | bor | bor |

- "X" = topshirilmaydi: vazifa **yaratilmaydi**, oylik jadvalda "—" ko'rinadi (jadvaldagi "X" ning o'zi).
- Katak qiymatlari: `1` faqat **topshirilgandan keyin** yoziladi ("Bajarildi" bosilganda), `0` hali topshirilmagan, `X` topshirilmaydi.
- Haqiqiy jadvaldan misol: SHERPROM STROY (AOS) — QQS va Foyda `X`; INSAR MIX TRADE (QQS) — AOS `X`.
- Tur o'zgarsa (`tax_type_effective_from`): shu sanadan boshlab hisobotlar ro'yxati almashadi. Joriy davrda endi qo'llanmaydigan **ochiq** vazifalar bekor qilinadi (o'chirilmaydi, `audit_log`'da qoladi), yangi qo'llanadiganlari yaratiladi, **bajarilganlari** o'zgarmaydi.
- Qoida kodda qotirilmagan: `report_type.applies_to` ma'lumotidan o'qiladi (6.3 jadvali seed).
- Mijozga xos istisno: import faylida soliq turi bo'yicha topshiriladigan katakda `X` bo'lsa, `client_report_exclusion` (shu oydan doimiy) — vazifa yaratilmaydi, jadvalda X. Faylda 0/1 kelsa yoki rahbar mijoz kartasidan olib tashlasa, belgi o'chadi.

- Generatsiya har oyning 1-kuni (shu oy davri); muddat **keyingi oyda** (`fn_report_due_at`): oktyabr AOS = 15.11, QQS = 20.11, INPS = 25.11. Jadvalda oy surilmaydi. Import: sarlavhadagi sana oyi = davr (`TODO(tasdiqlash)`: fayl sarlavhasidagi sana muddat bo'lsa, davr bir oy oldin bo'lishi kerak).
- Muddat kunlari va "qaysi soliq turiga qaysi hisobot" qoidasi **ma'lumot sifatida** (`report_type`), kodga qotirilmaydi. Qonun o'zgarsa rahbar sozlamadan tuzatadi.
- Holat bo'yicha hisobotlar (`report_type.requires_event_flag`: Dividend, Norezident foyda, Norezident QQS): kartada belgi yo'q — Hisobot topshirish jadvalida topshirish oyi katagiga **faqat rahbar** 1 / 0 / X qo'yadi (V30, faqat o'z oyi; buxgalter faqat ko'radi). Holat oyi katagida, muddati **keyingi** oyda ("hisobot oyidan keyingi oyning 20 kunigacha", V36); `client_report_event.month` = katak oyi. Importda shu ustunda 0/1 = holat bo'lgan (belgi qo'yiladi), X = holat yo'q.
- Soliq turi o'zgarsa (`effective_from`), hisobotlar ro'yxati shu sanadan almashadi; o'tgan davrlar o'zgarmaydi.

### 6.4 Vazifa holatlari
`Bajarilishi kerak → Jarayonda → Mijozdan kutilmoqda → Bajarildi`
- "Jarayonda" bosilganda taymer o'zi yoqiladi (`time_entry`), holatdan chiqqanda to'xtaydi.
- "Mijozdan kutilmoqda" kechikish buxgalter aybi emasligini ko'rsatadi.
- Ish 1C'da bajariladi, tizimda faqat holat belgilanadi.

### 6.5 Ranglar
- Qizil: muddati o'tgan
- Sariq: muddatga 24 soatdan kam qoldi
- To'q sariq: mijozdan hujjat kutilmoqda
- Yashil: bajarildi
- "Muddati o'tgan" **saqlanmaydi**, `due_at` va holatdan hisoblanadi.

### 6.6 "Bajarildi" bosilganda
1. Buxgalter "Bajarildi" bosadi (rahbar oylik jadvalda katakchani ham bosishi mumkin).
2. Rahbarga bildirishnoma boradi.
3. Xato bosilsa 5 soniya ichida "Bekor qilish" mumkin.

Qaror: bildirishnoma `deliver_at = now + 5s` bilan navbatga qo'yiladi; "Bekor qilish" holatni qaytaradi va bildirishnomani `cancelled_at` bilan bekor qiladi. Shunda rahbarga xato xabar ketmaydi.

### 6.7 Eslatmalar
- Muddatga 24 soat qolganda vazifa sariq.
- Muddat o'tsa qizil, buxgalter va rahbarga xabar.
- Kechikkan mijozlar (`CLIENTS_OVERDUE`): har kuni `sendAt` soatida bitta yig'ma xabar — buxgalterga o'z mijozlari (vazifa mas'uli, bo'lmasa mijoz buxgalteri), rahbarga hammasi. Kechikish kuni = eng eski ochiq muddati o'tgan vazifadan beri kalendar kunlar. Mijoz faqat "eslatma kuni"da kiradi: `setting.overdue_reminder.steps` (`fromDay`, `everyDays`), standart 1,2,3,5,7,10,13,16,23,30… Rahbar sozlamadan o'zgartiradi.

### 6.8 Buxgalter almashsa
Rahbar mijozga boshqa buxgalter tayinlaydi; tugallanmagan vazifalar yangisiga o'tadi, bajarilganlari eskisida tarixda qoladi. Hammasi `audit_log`'da.

### 6.9 Shoshilinch vazifa (10 soniya)
"+ Shoshilinch": mijoz tanlanadi, matn yoziladi yoki tayyor shablon; tizim **eng kam ochiq vazifali** buxgalterni birinchi taklif qiladi; buxgalter ekranida qizil xabar + Telegram; muddat odatda shu kuni 18:00.
Fayllar (V54–V55, rahbar qarori 2026-11-17): «Yangi vazifa» oynasida rasm, video, ovoz (brauzerda yozish yoki audio fayl — mp3/m4a/ogg/wav), istalgan hujjat; 📎, sudrab tashlash, Ctrl+V; ≤ 10 ta, har biri ≤ 20 MB. Oyna ochiqligida fayl **faqat brauzerda** — Telegram'ga hech narsa ketmaydi; «Yuborish» bosilganda vazifa bilan bitta so'rovda (`POST /api/tasks/urgent`, multipart: `files` + `filesMeta`) avval hammasi tekshiriladi, keyin **ichki chat bilan bir xil Telegram yopiq kanaliga** (`TELEGRAM_STORAGE_CHAT_ID`, faqat texnik belgi `crm-task KIND uID`) yuklanadi, oxirida vazifa yaratiladi. Fayl faqat yaratishda qo'shiladi. Ovozli xabar bo'lsa vazifa matni ixtiyoriy (rahbar qarori 2026-11-17; faqat rasm/hujjat bo'lsa matn yoki shablon kerak — `TEXT_REQUIRED`), matnsiz vazifa sarlavhasi «🎤 Ovozli xabar». Ko'rish: vazifa panelida (`GET /api/tasks/files/:id` — vazifani ko'ra oladiganlarga, aks holda 404). Buxgalter botiga vazifa xabaridan keyin fayllarning o'zi (fonda, qayta urinmasdan): rasm/video — albom, ovoz — ovozli xabar (`sendVoice`; brauzer m4a/ogg yozadi, Telegram qabul qilmasa hujjat), hujjat — fayl. Kanalda asl fayl hujjat bo'lib qoladi.
O'chirish (rahbar qarori): istalgan rahbar ochiq URGENT/MANUAL vazifani vazifa panelidan o'chiradi (tasdiq bilan, `DELETE /api/tasks/:id`, `requireLeader`). Jismonan o'chmaydi — `CANCELLED`, `cancel_reason = 'LEADER_DELETED'`, audit'da qoladi; taymer to'xtaydi, kutilayotgan o'tkazish so'rovi va yetkazilmagan xabarlar bekor; mas'ul (va so'rov qabul qiluvchisi)ga `TASK_CANCELLED` (ilova + Telegram), ekrandagi qizil xabar yopiladi. Bajarilgan vazifa va oylik ish/hisobot o'chirilmaydi.

### 6.9.1 Vazifani boshqa xodimga o'tkazish (V40)
Faqat Shoshilinch va qo'lda yaratilgan (URGENT/MANUAL) ochiq vazifa. So'rovni vazifa egasi (mas'ul) yoki rahbar yuboradi; sabab majburiy (Menga tegishli emas / Bandman / Boshqa sabab + matn). Qabul qiluvchi rozilik beradi ("Qabul qilaman / Rad etaman" — "Mening kunim" yuqorisida va vazifa panelida); qabul qilinguncha vazifa eski egasida. Bitta vazifada bitta kutilayotgan so'rov (`task_transfer`), zanjir cheklanmaydi. Qabul qilinsa "Jarayonda" → "Bajarilishi kerak" (taymer to'xtaydi). Bildirishnomalar: `TASK_TRANSFER` (qabul qiluvchiga), `TASK_TRANSFER_RESULT` (so'rovchi, eski egasi; qabulda vazifa muallifi ham). Hammasi `audit_log`'da. Faqat buxgalterga o'tkaziladi (`TODO(tasdiqlash)`). Rahbar nazorati: dashboarddagi "Shoshilinch vazifalar" jadvalida "Kim berdi" va "Zanjir" ustuni (`GET /api/tasks?transfers=true`: birinchi egasi → qabul qilganlar, kutilayotgani sariq, rad etilgani chizilgan; ustiga olib borilsa sana/sabab bilan to'liq tarix).
Telegram bot buyruqlari (faqat o'qish, holat CRM'da o'zgaradi): rahbar — `/urgent` (barcha shoshilinch, mas'ul va holat bilan), `/overdue` (kechikkanlar buxgalter bo'yicha), `/team` (xodimlar kesimi); buxgalter — `/tasks`, `/urgent` (faqat o'zi); operator — buyruq yo'q. Chat → xodim har so'rovda bazadan (faol), rol serverda tekshiriladi; menyu har chatga rolga qarab (`setMyCommands` scope chat). Barcha bot xabarlari HTML "post" ko'rinishida (`telegramFormat.ts`: `post()`, har dinamik qiymat `esc()` — ekranlanmasa Telegram 400 qaytaradi).
Shoshilinch va o'tkazilayotgan vazifa — kompyuter (brauzer Notification API) bildirishnomasi ham: CRM brauzerda ochiq tursa, boshqa dasturda ishlayotganda ham ekranda chiqadi. Brauzer yopiq bo'lsa — Telegram.

### 6.10 Oylik jadval (Google Sheet ko'rinishi)
Qatorda mijoz, ustunda hisobot va muddati. Katakcha holati vazifadan olinadi:

| Katak | Ma'nosi |
|---|---|
| `1` / ✓ | topshirildi (vazifa DONE) |
| `0` / ○ | hali topshirilmagan (vazifa ochiq) |
| `!` | muddati o'tdi (hisoblanadi) |
| `X` / — | topshirmaydi (vazifa yaratilmaydi, soliq turi/holat sabab) |

Jadval Exceldagidek, detail sahifa yo'q (rahbar qarori). Rahbar katakni bosib **1 / 0 / X** tanlaydi — soliq turi qoidasi to'smaydi (`client_report_cell`, V30; qoida faqat boshlang'ich qiymat). Tanlov keyingi oylarga ham o'tadi (Exceldagi nusxa kabi), holat bo'yicha hisobotda faqat o'z oyi. 1 — vazifa "Bajarildi" (6.6 oqimi, undo); 0 — vazifa ochiq (bajarilgani qayta ochiladi); X — vazifa bekor (bajarilgani ham, audit'da). Fayl importi o'z oyidan boshlab qo'lda tanlovni almashtiradi. STIR, nom, soliq turi (almashsa tasdiq), holat, izoh — katakning o'zida. Soliq turi tarixi va holat belgilari mijoz kartasida (`/clients/:id`). Buxgalter faqat ko'radi (server `requireLeader`).
Shartnoma tugashi va qaytarish — «Mijozlar» bo'limida (6.15). Bu sahifada yangi mijoz va Excel yuklash yo'q (V51).

### 6.11 Dashboard
- Mijozlar bo'yicha: joriy oy tayyor / jarayonda / kechikkan, umumiy foiz, muddati o'tganlar ro'yxati.
- Buxgalterlar bo'yicha: bajargan (kun/hafta/oy), o'z vaqtida foiz, kechikkan, ochiq vazifa (yuklama), ishga sarflangan vaqt.
- "O'z vaqtida" = `done_at <= due_at`.
- "Jarayonda" kartasi ustunlari: "Bajarilishi kerak" / "Bajarildi" — belgilanadigan oy; "Jarayonda" / "Mijozdan kutilmoqda" — hozirgi holat, barcha oylar (shoshilinch vazifa joriy oy davrida, dashboard oyi esa o'tgan oy — aks holda doim 0).
- Buxgalterlar jadvalidagi va "Mening kunim" kartasidagi "Kechikkan" = muddati o'tgan **"Bajarilishi kerak"** vazifalar (rahbar qarori): "Jarayonda" yoki "Mijozdan kutilmoqda"ga o'tkazilgani sanalmaydi. Vazifaning qizil rangi va kunlik eslatma (6.7) o'zgarmaydi.
- Buxgalter biriktirilmagan mijoz (`accountant_id` NULL) dashboarddagi hech bir natijaga kirmaydi (rahbar qarori): kartalar, foizlar, kechikkan vazifalar, mijozlar va Buxgalterlar jadvali. Ular faqat "Kamchiliklar" sahifasida (`unassignedClients`) — biriktirilgach hisobga qaytadi.

### 6.12 Ichki chat (V41)
Barcha xodimlar (rahbar, buxgalter, sotuv operatori) bir-biri bilan yakkama-yakka yozishadi (guruh yo'q). O'ng pastki burchakda yumaloq chat tugmasi — jami o'qilmaganlar soni; ichida Telegram'dagidek suhbatdoshlar ro'yxati (oxirgi xabar, vaqt, har biridan o'qilmaganlar soni, ✓/✓✓). Real vaqt SSE orqali (`chat-message`, `chat-read`); Telegram'ga yuborilmaydi. Suhbat ochilganda xabarlar o'qilgan bo'ladi. O'z xabarini (faqat yuboruvchi, vaqt cheklovisiz) tahrirlash — "tahrirlangan" belgisi bilan; o'chirish — ikkala tomonda yo'qoladi (yumshoq, `deleted_at`, V42). Xabar bosilganda yoki o'ng tugma bilan menyu chiqadi; bo'sh maydonda ↑ — oxirgi xabarni tahrirlash. Faolsizlantirilgan xodimga yozilmaydi, yozishma ro'yxatda qoladi. API: `/api/chat` (hamma rol, faqat o'z yozishmalari).

Chatda fayl (V43, V44, rahbar qarori): 📎 menyusi Telegram kabi — «Rasm yoki video» va «Fayl» (istalgan hujjat: faqat yuklab olinadi, `attachment` + `sandbox`); rasm, video (tanlash, sudrab tashlash, Ctrl+V), ovozli xabar va dumaloq video xabar (brauzerda MediaRecorder bilan yoziladi, video xabar ≤ 60 s). Bitta xabarda bitta fayl, matn — izoh (bo'sh bo'lishi mumkin). **Ombor — Telegram yopiq kanali** (`TELEGRAM_STORAGE_CHAT_ID`, bot kanal admini): server faylni `sendDocument` bilan kanalga yuklaydi (siqilmaydi); dumaloq video xabar kanalda ham dumaloq — brauzer kvadrat (384×384) MP4 yozadi, server `sendVideoNote` qiladi (MP4 yozolmaydigan brauzerda, masalan Firefox, hujjat bo'lib qoladi), bazada faqat `file_id` va kanal posti saqlanadi. Brauzerga fayl doim server orqali (`GET /api/chat/files/:id`, faqat suhbat ishtirokchilariga, bot tokeni chiqmaydi). Chegara 20 MB (Bot API `getFile` yuklab olish chegarasi). Tanlangan video yuborishdan oldin brauzerda siqiladi (rahbar qarori, `compressVideo`): ≤ 60 s — dumaloq video xabar (384×384 MP4), uzunrog'i — oddiy video (≤ 640px, bitreyt 20 MB ga sig'adigan); asl fayl 1 GB gacha. Siqish video davomiyligicha vaqt oladi. Turlar: rasm JPG/PNG/WEBP/GIF, video MP4/WEBM/MOV, ovoz webm/ogg/mp4 (SVG/HTML rasm sifatida yo'q, faqat «Fayl» bo'lib). Rasm Telegram Desktop kabi ochiladi: pastda yuboruvchi va vaqt, kattalashtirish/burish/yuklab olish. Kanalga ism yoki matn yuborilmaydi — faqat texnik belgi. Kanal sozlanmagan bo'lsa chatda faqat matn. O'chirilgan xabarning fayli ilovada berilmaydi, kanalda arxiv sifatida qoladi (`TODO(tasdiqlash)`).

### 6.14 Server va to'lov (Railway, rahbar qarori)
Faqat rahbar: "Server" sahifasi (`GET /api/server/status`, `requireLeader`). Railway GraphQL API'dan (faqat o'qish, `RAILWAY_TOKEN` + project/service/environment ID, 1 daqiqa kesh): server holati oddiy tilda (Ishlayapti / Ishlamayapti / Uxlab turibdi / Yangilanmoqda), yuklama (CPU, RAM), keyingi to'lov sanasi va qolgan kun, bu davr xarajati, tarif, karta (oxirgi 4 raqam). Deploy tarixi va restart tugmasi yo'q (rahbar qarori). Sana va summa API'dan, qo'lda kiritilmaydi. To'lov Railway'da (karta ulanadi, har oy o'zi yechiladi) — "Railway'da to'lash" havolasi. Eslatma `SERVER_PAYMENT` — barcha faol rahbarlarga 3 va 1 kun oldin va to'lov kuni (09:00 dan keyin), to'lov o'tmasa (PAST_DUE/UNPAID) har kuni; ilova + Telegram. Server yiqilsa xabar yuborilmaydi (rahbar qarori). Token bo'lmasa sahifada "Railway ulanmagan". Sinov (trial) davrida to'lov yo'q: sana — sinov tugashi, aniq soat bilan (`billingPeriod.start` + 30 kun, `nextPaymentAt`; `trialDaysRemaining` bilan 1 kundan ortiq farq qilsa — faqat kun), kredit qoldig'i va qisqa ogohlantirish "Server tarifi 16.11.2026, soat 13:19 da tugaydi. Undan oldin to'lov qiling, aks holda server to'xtaydi." (sahifa, ilova va Telegram — bir xil matn); eslatma ham sinov tugashiga (3, 1, 0 kun). 3 kun qolganda (yoki to'lov o'tmasa) rahbarga har sahifaning eng yuqorisida banner (38px) — `ServerBillingBanner`: 1–3 kun amber, 1 kundan kam / tugagan / to'lov o'tmagan qizil, ustidan oq yaltirash (`.shimmer-effect`), matnlar har 3 soniyada almashadi, o'ngda orqaga sanoq (kun · soat : daqiqa : soniya; 0 kunda faqat soat), × — shu kun oxirigacha yopiladi (ertasi kuni yana chiqadi); sanoq brauzerda, server holati faqat ochilganda va har 30 daqiqada so'raladi. `TODO(tasdiqlash)`: sinovda `billingPeriod.start` = sinov boshi deb olingan. `currentUsage` dollarda (haqiqiy javobda tasdiqlandi). `TODO(tasdiqlash)`: `nextInvoiceCurrentTotal` sentda deb olingan (obuna bo'lgach tekshiriladi).

### 6.16 «Telegram» bo'limi — firma akkaunti CRM ichida (V53, rahbar qarori 2026-11-17, "A" varianti)
Firmada bitta Telegram akkaunt bor, mijozlar bilan hamma shu akkauntdan yozishadi. CRM shu akkauntga bitta "qurilma" (Telegram «Qurilmalar»da «Buxgalteriya CRM») sifatida ulanadi.
- Ulash/uzish — faqat rahbar (`/telegram`): firma raqami → Telegram yuborgan kod → (bo'lsa) 2FA paroli. `POST /api/tg/login/start|code|password`, `POST /api/tg/logout` (Telegram'dan ham chiqadi). Kod/parol saqlanmaydi, sessiya shifrlangan. Telefondan qurilma o'chirilsa — ishga tushishda sessiya o'chiriladi, rahbar qayta ulaydi (`TG_SESSION_REVOKED` audit).
- Ko'rish va yozish — rahbar va **hamma buxgalterlar hamma chatni** (rahbar qarori); operatorga yopiq (`requireStaff`).
- Ombor — Telegram'ning o'zi (rahbar talabi: server to'lmasin): chatlar ro'yxati server xotirasida (ulanganda ≤ 500 ta, keyin Telegram hodisalaridan yangilanadi, 10 daqiqada bir to'liq), xabarlar har safar Telegram'dan (so'nggi sahifa 15 s kesh), fayllar so'ralganda Telegram'dan oqib o'tadi (≤ 50 MB, brauzer keshlaydi). Shaxsiy chatlar, guruhlar, kanallar (2026-11-17 dan; yozish faqat egasi/adminga — `canWrite`), arxiv bor.
- Har CRM'dan yozilgan xabarda xodim ismi (`tg_sent_message`); Telegram ilovasidan yozilgani ismsiz. Chat ochilganda Telegram'da ham o'qilgan bo'ladi. Real vaqt SSE: `tg-message`, `tg-edit`, `tg-delete`, `tg-read`, `tg-dialogs`, `tg-status` (faqat rahbar/buxgalterlarga). Menyuda o'qilmaganlar soni (arxivdan tashqari).
- Akkauntni himoya: ommaviy yuborish yo'q, ulash urinishlari cheklangan (15 daqiqada 10), Telegram FLOOD_WAIT `TG_FLOOD_WAIT` bo'lib qaytadi.
- Ko'rinish (rahbar talabi, 2026-11-17): Telegram Web bilan bir xil — kirish ekrani (mamlakat + raqam → kod, 5 xona yozilishi bilan o'zi yuboriladi → 2FA), ikki ustun, Telegram ranglari/shrifti (`.tg` CSS o'zgaruvchilari, `index.css`), yorug'/qorong'i. Profil rasmlari (`GET /api/tg/photo/:peerId`, server xotirasida ≤ 400 ta kichik avatar), «online / oxirgi marta», «yozmoqda…» (`tg-typing`, saqlanmaydi), matn formatlash (entity'lar), javob (reply), ovozli xabar to'lqini, video/fayl kichik rasmi (`?thumb=1`). «Telegram» sahifasida ichki chat tugmasi yashiriladi. Ulanish WebSocket (443) orqali — ba'zi provayderlar oddiy TCP'ni to'sadi (`TG_USE_WSS`).
- Jildlar (Telegram papkalari, 2026-11-17): `GET /api/tg/folders` — Telegram'dagi qoidalar (turlar, qo'shilgan/chiqarilgan/qadalgan chatlar, «o'qilganlar/ovozsizlar/arxiv kirmasin»), server xotirasida, telefondan o'zgarsa `tg-folders`. Qaysi chat qaysi jildga kirishi brauzerda (`lib/tgFolders.ts`). Katta ekranda (lg+) chapda jildlar ustuni (Telegram Desktop), kichikda qidiruv ostida yorliqlar. Jild belgisidagi son — o'qilmagan chatlar soni.
- Xabar menyusi (o'ng tugma / barmoq bosib turish), Telegram Desktop tartibida: Javob berish, Tarjima qilish (Telegram tarjimoni, `POST …/translate`), Matnni nusxalash | Tahrirlash (o'z xabari, 48 soat, `PATCH …/messages/:id`; bo'sh maydonda ↑), Qadash/olish (ovozsiz, `POST …/messages/:id/pin`, tepada «Qadalgan xabar» paneli, `GET …/pinned`, `tg-pinned`), Uzatish (chat tanlash, bir so'rovda ≤ 5 chat), Tanlash (bir nechta: nusxalash/uzatish/o'chirish) | O'chirish (tasdiq bilan; shaxsiy chatda «… uchun ham o'chirilsin», kanal/superguruhda har doim hammada). Tahrirlash, o'chirish, qadash `audit_log`ga yoziladi (`tg_message`, matnsiz).
- Media Telegram kabi, CRM ichida (alohida tab/oyna emas, 2026-11-17): rasm/video bosilsa butun ekranli ko'ruvchi (`TgViewer`: kattalashtirish/surish, ←/→ chatdagi oldingi/keyingi, uzatish, yuklab olish, izoh; video — o'z pleeri: vaqt chizig'i, ovoz, tezlik, kichik oyna, to'liq ekran). Video/ovoz/dumaloq video **oqim** bilan: `GET …/media/:id/link` → 6 soatlik imzoli `/api/tg-stream/:token` (JWT, `aud=tg-stream`, har so'rovda xodim faolligi/roli tekshiriladi), HTTP Range, Telegram'dan 512 KB bo'laklarda, serverda saqlanmaydi; `?dl=1` — hajm cheklovisiz yuklab olish. Ovozli/dumaloq xabar: bittasi o'ynaydi, tugasa keyingisi o'zi boshlanadi, tepada pleer paneli (1x/1.5x/2x, brauzerda eslab qolinadi), dumaloq video bosilganda kattalashadi + progress halqasi (`lib/tgPlayer.ts`).
- CRM'dan rasm/video/fayl yuborish (2026-11-17, rahbar qarori: serverda ham, bazada ham saqlanmaydi; unumdorlik hisobga olingan): 📎 (rasm yoki video / fayl), sudrab tashlash (ikki zona: fayl sifatida / tezkor), Ctrl+V. Oyna ochilishi bilan yuklash boshlanadi (`POST /api/tg/upload`, tana — fayl, `application/octet-stream`, ≤ 100 MB, xodimga 15 daqiqada 150 ta): server vaqtinchalik faylga yozadi → navbat bilan (bir vaqtda ≤ 2 ta, bitta Telegram ulanishi band bo'lib qolmasin) diskdan bo'lak-bo'lak Telegram'ga yuklaydi → vaqtinchalik fayl darhol o'chadi (ishga tushishda ham tozalanadi); xotirada faqat Telegram havolasi 1 soat. `POST …/send-media` — izoh bilan bitta xabar yoki albom (≤ 10, rasm/video va fayllar alohida). Rasm «siqib» tanlansa brauzerda 2560 px JPEG'ga kichraytiriladi (Telegram ham shunday siqadi), video o'lcham/davomiylik bilan (Telegram'da o'ynaydi). Chatda yuklanayotgan xabar progress, bekor qilish va qayta urinish bilan (`lib/tgSend.ts`, `TgSend.tsx`, `tgUpload.ts`). Bazaga faqat `tg_sent_message` qatori.
- Albomlar (Telegram `groupedId`): ketma-ket bir guruh xabar chatda bitta pufakcha — rasm/video to'r (qatorlarda 1–3 ta, `AlbumGrid`), fayllar bir pufakchada ketma-ket; izoh, vaqt va belgilar bitta. O'ng tugma qaysi katakda bosilsa — o'sha xabar menyusi; tanlash albomni birdan belgilaydi.
- 1-bosqich (hozir): ulash, chatlar, matn yozish, rasm/video/ovoz/fayllarni ko'rish. Keyingi bosqichlar (rahbar bilan kelishilgan): chatni mijoz kartasiga bog'lash (telefon bo'yicha), xabar qidiruvi, reaksiyalar, jildlarni CRM'dan tahrirlash.

### 6.17 Ko'rinish — qor effekti (rahbar so'rovi 2026-12-18)
Firma bo'yicha bitta sozlama (`setting.appearance`: `snow`, `snowOverCards`): rahbar Sozlamalar → Umumiy → Ko'rinishda yoqadi/o'chiradi, hamma xodimda (operator ham) darhol o'zgaradi (SSE `appearance`). `GET /api/appearance` — hamma rol, `PUT` — `requireLeader`, audit'da. Oldin har brauzerda alohida (localStorage) edi. "Harakatni kamaytirish" yoqilgan qurilmada qor ko'rsatilmaydi. `TODO(tasdiqlash)`: standart — yoqilgan.

## 7. Excel import (jadval fayllari)

Haqiqiy jadval ustunlari:
`№ | STIR | Korxona nomi | Soliq turi | JSHDS dd.mm.yyyy | To'lov manbai dd.mm.yyyy | AOS dd.mm.yyyy | QQS dd.mm.yyyy | FOYDA dd.mm.yyyy | INPS | Poruchenya JSHDS | Қилиниши лозим бўлган ишлар`

- Oxirgi ustun **erkin izoh** (masalan "Tugatishga bergan", "01.01.2026 dan AOS to'lovchisi"). Doimiy ishlar ro'yxati emas.
- Migratsiyada izoh uch joyga bo'linadi: `status` (Tugatishga bergan → LIQUIDATING), `tax_type_effective_from` (01.01.2026), `note`. Avtomatik ajratib bo'lmaganlar **qo'lda tekshirish hisobotiga** tushadi, jim taxmin qilinmaydi.
- Kirill/lotin aralashmasi: `AOC`/`AOS`, `ҚҚС`/`QQS` → `tax_type` enumga normallashtiriladi; `name_normalized` (kirill→lotin, kichik harf, MChJ/МЧЖ bir xil) qidiruv uchun.
- Sarlavhadagi sanalar har oyda o'zgaradi (yangi ustun/varaq); ustunni sarlavha matnidan aniqlang, indeksdan emas.
- Import fayl turini sarlavhadan o'zi aniqlaydi: kamida 3 ta doimiy ish ustuni (`routine_work_type.sheet_aliases`) bo'lsa "Бухгалтер ишлари" fayli → Buxgalter ishlari sahifasi (mijoz maydonlari, buxgalter, my.mehnat.uz, har ish uchun "qaysi oygacha bajarilgan"); aks holda hisobot jadvali → Hisobot topshirish sahifasi.
- Jadval **boricha** yuklanadi (V24): tanilmagan qiymat tashlanmaydi va taxmin qilinmaydi. Soliq turi tanilmagan qator ("Қ АОС", bo'sh; ЯТТ/YaTT V33'dan taniladi; oldin yuklangan ЯТТ mijozlar ilova ishga tushganda o'zi YaTT bo'ladi — `adoptRecognizedTaxTypes`) mijoz bo'ladi (`tax_type` NULL, vazifa chiqmaydi), kataklari `client_report_raw`da saqlanib jadvalda fayldagidek ko'rinadi; rahbar kartada turni tanlasa (yoki keyingi faylda kelsa) kataklar o'zi qo'llanadi. Tanilmagan ish katagi (`eri`, `28,02,2025(14)`) `client_routine_raw`da, oy kiritilganda o'chadi. Hisobot katagi ham fayldagidek (rahbar qarori): soliq turiga zid 0/1 qo'lda tanlov kabi qo'yiladi (`client_report_cell`, ⚠ bilan), bajarilgan vazifada 0 — qayta ochiladi, 1/0/X deb tanilmagan matn `client_report_raw`da katakda ko'rinadi (rahbar 1/0/X tanlasa o'chadi). Izohdagi "Ketgan"/"Kerak emas" → ARCHIVED, "bankrot" → LIQUIDATING. Bir faylda takroriy STIR yoki nomi tizimdagidan butunlay farqli STIR qatori yozilmaydi (review). Izohdagi login/parol izohga yozilmaydi.
- Bo'limlar (V51, rahbar qarori 2026-11-16 — V25 dagi "har bo'lim o'z faylidan" qoidasi o'rniga): hamma mijoz Hisobot topshirishda (`in_reports`, hamma mijozga har oy hisobot). Hisobot jadvali fayli mijozni Hisobot topshirishga, «Бухгалтер ишлари» fayli — Buxgalter ishlariga **va** Hisobot topshirishga qo'shadi (shartnomasi tugagan mijoz shu fayl bilan ikkala bo'limga qaytadi). Bazada yo'q korxona yangi mijoz bo'lib qo'shiladi. Bo'limida yo'q mijozga o'sha bo'lim vazifalari chiqmaydi; INPS Buxgalter ishlaridagi mijozda bitta hisobot vazifasi. V51 migratsiyasi faqat Buxgalter ishlarida turgan mijozlarni Hisobot topshirishga qo'shdi (joriy oydan; vazifalarini API ishga tushgandagi generator yaratadi).
- "Excel yuklash" faqat «Mijozlar» bo'limida (faqat rahbar, `kind` berilmaydi — tur sarlavhadan): avval dry-run + hisobot, keyin yuklash. `kind` parametri API'da qoldi (berilsa mos kelmagan fayl `WRONG_FILE_KIND`). Bir xil fayl (SHA-256) qayta yozilmaydi. Davriy sinxron yo'q.
- Import kamchiliklari (V27) — alohida "Qo'lda tekshirish" ro'yxati/tugmasi yo'q (rahbar qarori): hammasi jadvalda korxona nomi yonidagi ⚠ belgisida (ustiga olib borilsa matni). Har sahifada faqat o'z jadvali faylining kamchiliklari: ma'lumot yo'q yoki tizimdagidan farq qiladi. Import faqat o'z bo'limidagi eski yozuvlarni yopadi. Izoh farqi kamchilik emas: izoh bo'sh bo'lsa fayldan to'ldiriladi, aks holda tizimdagisi qoladi. Kartadagi blokda "Hal qilindi" yo'q (V28): yozuv o'z maydoni (`fields`) o'zgartirilib saqlansa yoki ish katagida oy kiritilsa o'zi yopiladi; maydonsiz "tekshiring" yozuvi karta to'liq saqlanganda (`reviewed`).

### 6.15 «Mijozlar» bo'limi (V51, rahbar qarori 2026-11-16)
Faqat rahbar (`/clients`; buxgalter shu manzilni ochsa — `/works`). Barcha mijozlar bitta ro'yxatda (buxgalter biriktirilgan va biriktirilmagan, Arxiv holatidagilar ham). Yorliqlar: Hammasi (`in_reports`) / Buxgalter ishlarida / Faqat hisobotda / Shartnoma tugagan (`GET /api/clients?section=ALL|WORKS|REPORTS_ONLY|ENDED`, javobda har yorliq soni `sections`).
- **Yangi mijoz faqat shu yerda** (Buxgalter ishlari va Hisobot topshirishda tugma yo'q): rasmdagi forma + "Buxgalter ishlari bo'limida ham ko'rinsin" almashtirgichi (`POST /api/clients`, `inWorks`, standart false). Hisobot topshirishda har doim. Takror STIR — 409 `DUPLICATE` (`details.ended` — shartnomasi tugagan: qaytariladi, yangisi yaratilmaydi). Lead'dan aylantirishda ham shu almashtirgich.
- STIR, nom, soliq turi (almashsa tasdiq), buxgalter, holat — katak ichida (`PATCH /api/clients/:id`); qolgani kartada.
- Buxgalter ishlari almashtirgichi (`PATCH inWorks`, faqat rahbar): yoqilsa joriy oydan oylik ishlar chiqadi, o'chirilsa (tasdiq bilan) ochiq oylik ishlar bekor (`reconcileClient`), bajarilganlari va tarix qoladi. Shartnomasi tugagan mijozda yopiq (409 `CLIENT_ENDED`).
- Shartnoma tugadi (`POST /api/clients/:id/end-contract`): mijoz o'chirilmaydi — `in_reports = in_works = false`, barcha ochiq vazifalari bekor (bajarilganlari va audit qoladi). Qaytarish (`POST /api/clients/:id/restore`): faqat Hisobot topshirishga (joriy oy hisobotlari chiqadi), Buxgalter ishlari alohida yoqiladi.
- O'chirish (V52, rahbar qarori 2026-11-16): faqat «Shartnoma tugagan» ro'yxatidan, tasdiq bilan (`DELETE /api/clients/:id`, faqat rahbar; shartnomasi davom etayotgan mijozda 409 `CLIENT_NOT_ENDED`). Yumshoq: `deleted_at`, mijoz hech qayerda ko'rinmaydi (ro'yxatlar, karta 404, qo'ng'iroqlar bog'lanishi, import qidiruvi), STIR bo'shatiladi (eski qiymati audit'da) — shu STIR qayta qo'shilsa yoki fayldan kelsa yangi mijoz bo'ladi. Bajarilgan vazifalar statistikada va audit qoladi. Ilovada qaytarilmaydi.
- Menyu: Mijozlar (rahbar) → Buxgalter ishlari (`/works`, oldin `/clients`) → Hisobot topshirish.

### 6.13 Qo'ng'iroqlar jurnali (V46, rahbar tasdiqlagan "a" varianti)
Jurnal va statistika: CRM'dan qo'ng'iroq qilinmaydi, kiruvchi qo'ng'iroqda karta o'zi ochilmaydi. Yo'nalish va xodimni server CDR qatoridan aniqlaydi (`resolveCall`: ichki raqam `app_user.phone_ext` yoki 2–5 xonali raqam, tashqi raqam ≥ 7 raqam). Raqam xodimga keyinroq biriktirilsa, egasiz eski qo'ng'iroqlar unga o'tadi. Mijoz yoki lead bog'lanishi saqlanmaydi, o'qish paytida telefon bo'yicha topiladi (`fn_phone_keys`: oxirgi 9 raqam, vergul bilan bir nechta). Ruxsat: rahbar hammasini va statistikani ko'radi, boshqa xodim faqat o'z qo'ng'iroqlarini; mijoz kartasida — mijozni ko'ra oladigan xodim; lead oynasida — rahbar va operator. CDR vaqti `PBX_CDR_TIMEZONE` (standart Asia/Tashkent).
Jonli kiruvchi qo'ng'iroq (rahbar qarori 2026-12-14 — rahbar kim qo'ng'iroq qilayotganini bilmayapti): `pbx-agent` Asterisk AMI'ga ulanadi (`manager.conf`: `bindaddr = 127.0.0.1`, `read = call`, `write` bo'sh — tarmoqqa ochilmaydi, buyruq yo'q; `AMI_USER`/`AMI_SECRET`) va `POST /api/calls/live` ga (`PBX_INGEST_TOKEN`) RING / ANSWER / END yuboradi. CRM raqamni `fn_phone_keys` bilan mijoz, bo'lmasa lead orasidan topadi va SSE `call-ring` bilan **jiringlayotgan xodim(lar)ga va barcha rahbarlarga** karta chiqaradi (`IncomingCall.tsx`, toast emas — rahbar talabi; 2026-12-18 dan o'ng pastki burchakda LinkedIn «Messaging» kabi panel: pastdan chiqadi, sarlavha/⌄ bilan pastga yig'iladi, fon qoraymaydi): nom, qo'ng'iroq qilgan raqamning mas'ul shaxsi (2026-12-17: kartadagi n-telefon — n-mas'ul shaxs, bittasi bo'lsa hamma raqam uniki, jufti yo'q bo'lsa chiqmaydi; `TODO(tasdiqlash)`), raqam, buxgalter / lead holati, oxirgi 3 ta qo'ng'iroq (2026-12-17, 2026-12-18 — bittadan uchtaga: shu mijozning istalgan raqami, aloqador shaxslarniki ham, jurnaldan; ring group'da bitta qo'ng'iroq bir marta — sana, yo'nalish, xodim, davomiylik yoki javobsiz; noma'lum raqamda faqat rahbarga; `TODO(tasdiqlash)`), «Kartani ochish» tugmasi (karta o'zi ochilmaydi); topilmasa «Noma'lum raqam». Mijoz nomi va buxgalteri jiringlayotgan **hamma** xodimga (rahbar qarori 2026-12-14, mijoz unga biriktirilmagan bo'lsa ham); «Kartani ochish» faqat kartani ko'ra oladiganga (rahbar, mijoz buxgalteri). Lead — rahbar va operatorga (ochiq lead), boshqaga faqat raqam. Ko'tarilsa boshqalarda «Ko'tardi: X». Karta faqat qo'ng'iroq tugaganda (server `call-end`) yoki pastdagi qizil «Yopish» bosilganda yopiladi (2026-12-18, rahbar so'rovi): yig'ish va «Kartani ochish» yopmaydi. CRM oynasi orqada bo'lsa — kompyuter bildirishnomasi. Holat server xotirasida (15 daqiqa), bazaga yozilmaydi. Asterisk 12+ (DialBegin, Linkedid) va 11 (Dial SubEvent) qo'llanadi.
Bo'lim ikki ichki sahifa (`/calls/staff` — «Xodimlar bo'yicha», faqat rahbar; `/calls/journal` — «Qo'ng'iroqlar jurnali»; `/calls` rahbarni analitikaga, boshqalarni jurnalga yo'naltiradi). Analitika (`GET /api/calls/stats` → `rows`, `daily`, `hourly`), Dashboard bloklari bilan (`CallAnalytics.tsx`): KPI kartalar (jami, gaplashish vaqti, kiruvchiga javob %, o'rtacha suhbat), xodimlar jadvali (bo'lakli chiziq + barcha sonlar, qator bosilsa jurnal shu xodim bo'yicha), kunlik dinamika, hafta kuni × soat issiqlik xaritasi (faqat tashqi qo'ng'iroqlar). Ranglar: chiquvchi — brend, kiruvchi — indigo, javobsiz — overdue, ichki — kulrang.

Audio yozuvlar (V48, rahbar qarori — xodimlarni nazorat qilish uchun): Asterisk yozgan suhbatlarni agent (`REC_DIR`) `POST /api/calls/recordings` ga yuboradi (ffmpeg bo'lsa OGG/Opus'ga siqib); CRM ularni Telegram yopiq kanaliga yuklaydi (`TELEGRAM_CALLS_CHAT_ID`, bo'sh bo'lsa chat ombori). Yozuvlar o'chirilmaydi — kanalda doimiy. Rahbar hammasini, **buxgalter** ko'ra oladiganlarini eshitadi (rahbar qarori, 2026-11-16): o'zi gaplashgan qo'ng'iroq (`user_id`/`peer_user_id`) yoki o'z mijozi raqami bilan bo'lgan qo'ng'iroq (`GET /api/calls/recordings/:id`, `requireStaff` + SQL tekshiruv, aks holda 404). Operatorga `recordingId` ham berilmaydi. Qo'ng'iroqqa bog'lanish o'qishda: fayl nomidagi UNIQUEID = `call_log.uniqueid`. Ilovada 20 MB gacha eshitiladi (getFile), kattasi faqat kanalda. Mijozlar yozib olinayotganidan xabardor qilinmaydi (rahbar qarori).

## 8. Tizimda yo'q (qilmang)

- CRM'dan qo'ng'iroq qilish (qo'ng'iroqlar jurnali va jonli kiruvchi qo'ng'iroq xabari bor — 6.13)
- Fayl yuklash (istisno: ichki chatdagi rasm/video/ovozli xabar/hujjat, V43–V44 — 6.12; qo'ng'iroq audio yozuvlari, V48 — 6.13)
- 1C va soliq.uz bilan avtomatik bog'lanish
- To'lov qabul qilish
- Mijozga avtomatik SMS/Telegram xabar (istisno: xodim «Telegram» bo'limida firma akkauntidan qo'lda yozadi — 6.16)

## 9. Zaxira va xavfsizlik

- Har kuni DB zaxira nusxasi.
- `audit_log` o'chirib bo'lmaydi (DB darajasida UPDATE/DELETE taqiqlanadi).
- Parollar hash, JWT qisqa muddatli, HTTPS, maxfiy kalitlar `.env`da (git'ga kirmaydi).

## 10. Hali ochiq masalalar (`TODO(tasdiqlash)`)

1. YaTT uchun jadvalda ustuni yo'q hisobotlar (Poruchenya, dividend, norezident, yillik) X deb olingan (V33).
2. Vazifa faqat buxgalterga o'tkaziladi, rahbarga emas (V40).
3. Chatda o'chirilgan xabar fayli Telegram kanalidan o'chirilmaydi (arxiv), fayl chegarasi 20 MB (V43).
4. Telefoniya (V46): Asterisk server vaqti Asia/Tashkent; CDR ustunlari cdr_csv standarti (uniqueid, userfield bilan) — serverchidan `--dry-run` natijasi bilan tasdiqlanadi; navbat/guruh qo'ng'iroqlarida javobsiz qolgan har bir tarmoq alohida qator bo'lishi mumkin.
5. Audio yozuvlar (V48): ofis serverida yozuvlar `/srv/records/YYYY-MM-DD/out_<ichki>_<raqam>_<HHMMSS>.wav` (nomida UNIQUEID yo'q) — agent CDR'dan raqam + tugash vaqti (±15 s) bo'yicha topib `X-Uniqueid` yuboradi; CDR vaqti GMT (`usegmtime=yes`) → Railway `PBX_CDR_TIMEZONE=UTC`; ilovada eshitish 20 MB gacha.
5. Server to'lovi (6.14): Railway API'dagi keyingi to'lov summasi (`nextInvoiceCurrentTotal`) sentda deb olingan — Hobby obunasi ochilgach dashboard bilan solishtiriladi.
