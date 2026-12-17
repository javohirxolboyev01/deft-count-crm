#!/usr/bin/env python3
"""
pbx-agent: Asterisk CDR faylidan (cdr_csv, Master.csv) yangi qatorlarni CRM'ga yuboradi.

Ofisdagi Asterisk serverida ishlaydi. Faqat chiquvchi HTTPS: serverda port ochilmaydi, Asterisk konfiguratsiyasi
o'zgartirilmaydi. Faqat Python 3.8+ standart kutubxonasi (pip kerak emas).

Sozlamalar (muhit o'zgaruvchilari, odatda /etc/pbx-agent.env):
  CRM_URL           https://crm.example.uz            (majburiy)
  PBX_INGEST_TOKEN  CRM'dagi PBX_INGEST_TOKEN bilan bir xil (majburiy)
  CDR_FILE          /var/log/asterisk/cdr-csv/Master.csv
  STATE_FILE        /var/lib/pbx-agent/state.json   (fayldagi qaysi joygacha yuborilgani)
  POLL_SEC          5
  CDR_COLUMNS       ustunlar nomi vergul bilan (bo'sh = cdr_csv standarti, ustunlar soniga qarab)
  REC_DIR           /var/spool/asterisk/monitor     (audio yozuvlar papkasi, ichki papkalari bilan; bo'sh = o'chiq)
  REC_STATE_FILE    /var/lib/pbx-agent/recordings.json (qaysi yozuvlar yuborilgani)
  REC_SINCE         2026-01-01   (shu sanadan eski yozuvlar yuborilmaydi; bo'sh = hammasi)
  AMI_USER          Asterisk manager.conf foydalanuvchisi (bo'sh = jonli qo'ng'iroq xabari o'chiq)
  AMI_SECRET        uning paroli
  AMI_HOST          127.0.0.1   (AMI faqat shu serverning o'zida ochiq bo'lishi kerak)
  AMI_PORT          5038

Jonli kiruvchi qo'ng'iroq (AMI, ixtiyoriy): tashqi raqam xodimga jiringlaganda CRM ekranida "kim qo'ng'iroq
qilyapti" xabari. Agent AMI'ga faqat o'qish uchun ulanadi (manager.conf: read = call, write bo'sh), Asterisk'ga
hech qanday buyruq yubormaydi. Hodisa: DialBegin -> RING, DialEnd(ANSWER) -> ANSWER, asl kanal Hangup -> END.

Yozuvni qo'ng'iroqqa bog'lash: fayl nomida UNIQUEID bo'lsa ('1762750800.123.wav') — CRM o'zi oladi. Bo'lmasa
(masalan 'out_1006_09913115_160235.wav', 'in_906338668_uztelecom_113659.wav') agent CDR'dan qidiradi: nomdagi
raqamlar (ichki raqam, telefon — oxirgi raqamlari) src/dst bilan mos, nomdagi soat (HHMMSS, bo'lmasa fayl vaqti)
qo'ng'iroq tugagan vaqtga +-15 s. CDR vaqti mahalliy yoki GMT (cdr.conf usegmtime) — ikkalasi ham sinaladi.

Audio: serverda ffmpeg bo'lsa yozuv OGG/Opus'ga siqiladi (soatiga ~10 MB), bo'lmasa asl fayl yuboriladi
(WAV soatiga ~60 MB; 50 MB dan kattasi Telegramga sig'maydi). Yozuvlar serverdan o'chirilmaydi.

Tekshirish:  python3 pbx_agent.py --dry-run      (oxirgi 5 qatorni qanday tushunganini ko'rsatadi, yubormaydi)
Tarixsiz:    python3 pbx_agent.py --from-end     (birinchi ishga tushishda eski qatorlarni o'tkazib yuboradi)
AMI sinovi:  python3 pbx_agent.py --ami-test     (AMI'ga ulanadi va qo'ng'iroq hodisalarini ekranga chiqaradi, yubormaydi)
"""
import calendar
import csv
import hashlib
import io
import json
import os
import queue
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.error
import urllib.request

BASE_COLUMNS = [
    "accountcode", "src", "dst", "dcontext", "clid", "channel", "dstchannel", "lastapp", "lastdata",
    "start", "answer", "end", "duration", "billsec", "disposition", "amaflags",
]
BATCH = 200
HEARTBEAT_SEC = 60
AUDIO_MIME = {".wav": "audio/wav", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".gsm": "audio/x-gsm", ".wav49": "audio/wav"}
REC_MAX_BYTES = 50 * 1024 * 1024   # Telegram Bot API yuklash chegarasi
REC_MIN_AGE_SEC = 120              # hali yozilayotgan faylga tegilmaydi
REC_SCAN_SEC = 30
REC_PACE_SEC = 3.5                 # Telegram kanalga ~20 xabar/daqiqa chegarasi
REC_BATCH = 50                     # bir aylanishda yuboriladigan yozuvlar (yangilari birinchi)
REC_MATCH_WINDOW_SEC = 15         # nomdagi soat va CDR tugash vaqti farqi
REC_MATCH_WAIT_SEC = 900           # CDR qatori kechiksa shuncha kutiladi, keyin bog'lanmasdan yuboriladi
UNIQUEID_IN_NAME = re.compile(r"\d{9,11}\.\d+")
CHANNEL_PEER = re.compile(r"^(?:PJSIP|SIP|IAX2|Local)/(\d{2,6})[-@;]")


def log(msg):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), msg, flush=True)


def columns_for(n, override):
    """cdr.conf [csv]: loguniqueid=yes -> +uniqueid, loguserfield=yes -> +userfield"""
    if override:
        return override
    if n <= 16:
        return BASE_COLUMNS[:n]
    if n == 17:
        return BASE_COLUMNS + ["uniqueid"]
    return BASE_COLUMNS + ["uniqueid", "userfield"] + ["extra%d" % i for i in range(n - 18)]


def parse_line(raw, override):
    # NUL va boshqa ikkilik baytlar (Master.csv'da uchraydi): qator tashlab ketilmaydi, faqat tozalanadi
    text = raw.decode("utf-8", errors="replace").replace("\x00", "").rstrip("\r\n")
    if not text.strip():
        return None
    try:
        row = next(csv.reader(io.StringIO(text)), None)
    except csv.Error:
        return None  # buzilgan qator butun agentni to'xtatib qo'ymasin
    if not row:
        return None
    cols = columns_for(len(row), override)
    fields = {c: v for c, v in zip(cols, row) if not c.startswith("extra")}
    if "start" not in fields:
        return None  # chala qator: CRM butun paketni rad etmasin
    return {"key": hashlib.sha1(raw.rstrip(b"\r\n")).hexdigest(), "fields": fields}


class Agent:
    def __init__(self):
        self.url = os.environ.get("CRM_URL", "").rstrip("/") + "/api/calls/ingest"
        self.token = os.environ.get("PBX_INGEST_TOKEN", "")
        self.cdr = os.environ.get("CDR_FILE", "/var/log/asterisk/cdr-csv/Master.csv")
        self.state_file = os.environ.get("STATE_FILE", "/var/lib/pbx-agent/state.json")
        self.poll = float(os.environ.get("POLL_SEC", "5"))
        cols = os.environ.get("CDR_COLUMNS", "").strip()
        self.override = [c.strip() for c in cols.split(",")] if cols else None
        self.state = self.load_state()
        self.last_sent = 0.0

    def load_state(self):
        try:
            with open(self.state_file) as f:
                return json.load(f)
        except (OSError, ValueError):
            return None

    def save_state(self):
        os.makedirs(os.path.dirname(self.state_file) or ".", exist_ok=True)
        tmp = self.state_file + ".tmp"
        with open(tmp, "w") as f:
            json.dump(self.state, f)
        os.replace(tmp, self.state_file)

    def post(self, records):
        body = json.dumps({"records": records}).encode()
        req = urllib.request.Request(
            self.url, data=body, method="POST",
            headers={"Content-Type": "application/json", "Authorization": "Bearer " + self.token,
                     "User-Agent": "pbx-agent/1"},
        )
        with urllib.request.urlopen(req, timeout=30) as r:
            self.last_sent = time.time()
            return json.loads(r.read() or b"{}")

    def read_new(self):
        """Oxirgi joydan to'liq qatorlar (yarim yozilgan oxirgi qator keyingi safar)"""
        with open(self.cdr, "rb") as f:
            f.seek(self.state["offset"])
            data = f.read(4 * 1024 * 1024)
        end = data.rfind(b"\n")
        if end < 0:
            return [], 0
        chunk = data[: end + 1]
        return chunk.splitlines(keepends=True), len(chunk)

    def tick(self):
        try:
            st = os.stat(self.cdr)
        except FileNotFoundError:
            return False
        if self.state is None:
            self.state = {"inode": st.st_ino, "offset": st.st_size if "--from-end" in sys.argv else 0}
            self.save_state()
        # logrotate: yangi fayl yoki qisqargan fayl -> boshidan
        if st.st_ino != self.state["inode"] or st.st_size < self.state["offset"]:
            log("CDR fayli almashgan, boshidan o'qiladi")
            self.state = {"inode": st.st_ino, "offset": 0}
            self.save_state()
        if st.st_size == self.state["offset"]:
            return False
        lines, consumed = self.read_new()
        if not lines:
            return False
        for i in range(0, len(lines), BATCH):
            part = lines[i:i + BATCH]
            records = [r for r in (parse_line(l, self.override) for l in part) if r]
            try:
                res = self.post(records) if records else {}
            except urllib.error.HTTPError as e:
                detail = e.read()[:500].decode("utf-8", "replace")
                if e.code == 400:
                    # Buzilgan paket abadiy to'xtatib qo'ymasin: log qilinadi va o'tkaziladi
                    log("CRM paketni qabul qilmadi (400), o'tkazildi: %s" % detail)
                else:
                    raise
            else:
                if records:
                    log("yuborildi: %s" % res)
            self.state["offset"] += sum(len(l) for l in part)
            self.save_state()
        # 4 MB'dan ko'p yangi ma'lumot bo'lsa (birinchi ishga tushish) — kutmasdan davom etadi
        return consumed >= 4 * 1024 * 1024 - 65536

    def run(self):
        if not self.token or self.url.startswith("/api"):
            sys.exit("CRM_URL va PBX_INGEST_TOKEN sozlanmagan")
        log("ishga tushdi: %s -> %s" % (self.cdr, self.url))
        if os.environ.get("AMI_USER", "").strip():
            AmiWatcher(self.url[: -len("/api/calls/ingest")], self.token).start()
        if os.environ.get("REC_DIR", "/var/spool/asterisk/monitor").strip():
            Recorder(self.url[: -len("/api/calls/ingest")], self.token, self.cdr, self.override).start()
        delay = self.poll
        while True:
            try:
                more = self.tick()
                if time.time() - self.last_sent > HEARTBEAT_SEC:
                    self.post([])  # CRM'da "aloqa bor" belgisi
                delay = self.poll
                if more:
                    continue
            except urllib.error.HTTPError as e:
                log("CRM xatosi %s: %s" % (e.code, e.read()[:300].decode("utf-8", "replace")))
                delay = min(delay * 2, 300)
            except (urllib.error.URLError, OSError, TimeoutError) as e:
                log("aloqa yo'q: %s" % e)
                delay = min(delay * 2, 300)
            time.sleep(delay)


def digits(v):
    return re.sub(r"\D", "", v or "")


def number_match(clue, value):
    """Telefon oxirgi raqamlari bo'yicha: '09913115' ~ '909913115', '906338668' ~ '998906338668', '1006' = '1006'"""
    if not clue or not value:
        return False
    short = min(len(clue), len(value))
    return short >= 3 and (value.endswith(clue) or clue.endswith(value)) and (short >= 7 or clue == value)


def name_clues(rel, mtime):
    """Fayl nomidan (vaqt, [raqamlar]). Vaqt: oxirgi 6 xonali qism (HHMMSS) fayl sanasida (yarim tun atrofida —
    fayl vaqtiga eng yaqin kun), bo'lmasa fayl vaqtining o'zi. Raqamlar: qolgan 3+ xonali raqamli qismlar."""
    parts = os.path.splitext(os.path.basename(rel))[0].split("_")
    nums = [p for p in parts if p.isdigit() and len(p) >= 3]
    when = mtime
    if nums and len(nums[-1]) == 6:
        hh, mi, ss = int(nums[-1][:2]), int(nums[-1][2:4]), int(nums[-1][4:])
        if hh < 24 and mi < 60 and ss < 60:
            nums = nums[:-1]
            base = time.localtime(mtime)
            day = time.mktime((base.tm_year, base.tm_mon, base.tm_mday, hh, mi, ss, 0, 0, -1))
            when = min((day - 86400, day, day + 86400), key=lambda t: abs(t - mtime))
    if not nums:
        return None
    return when, nums


class CdrIndex:
    """CDR qatorlari tugash vaqti (daqiqa) bo'yicha: yozuvni qo'ng'iroqqa bog'lash uchun. Faylni bir marta to'liq,
    keyin faqat yangi qatorlarini o'qiydi."""

    def __init__(self, path, override):
        self.path = path
        self.override = override
        self.inode = None
        self.offset = 0
        self.buckets = {}

    def refresh(self):
        try:
            st = os.stat(self.path)
        except OSError:
            return
        if st.st_ino != self.inode or st.st_size < self.offset:
            self.inode, self.offset = st.st_ino, 0  # logrotate: eski indeks ham qoladi (eski yozuvlar uchun)
        while st.st_size > self.offset:
            with open(self.path, "rb") as f:
                f.seek(self.offset)
                data = f.read(4 * 1024 * 1024)
            end = data.rfind(b"\n")
            if end < 0:
                return
            for line in data[: end + 1].splitlines():
                self.add(parse_line(line, self.override))
            self.offset += end + 1

    def add(self, rec):
        f = (rec or {}).get("fields") or {}
        uniqueid = (f.get("uniqueid") or "").strip()
        try:
            t = time.strptime((f.get("end") or "").strip()[:19], "%Y-%m-%d %H:%M:%S")
        except ValueError:
            return
        if not uniqueid:
            return
        # Kanal ichki raqamlari: ish vaqtidagi kiruvchi (ring group) — ko'targan xodim faqat dstchannel'da
        # ('PJSIP/1006-00000039'), yozuv nomi esa in_<raqam>_<ichki>_<HHMMSS>.wav
        peers = tuple(m.group(1) for m in (CHANNEL_PEER.match(f.get(k) or "") for k in ("channel", "dstchannel")) if m)
        row = ((digits(f.get("src")), digits(f.get("dst"))) + peers, uniqueid, f.get("disposition") == "ANSWERED")
        # usegmtime noma'lum: mahalliy va GMT talqini — 5 soat farq, raqamlar ham mos kelishi kerak
        for epoch in {time.mktime(t), calendar.timegm(t)}:
            self.buckets.setdefault(int(epoch // 60), []).append((epoch, row))

    def find(self, when, nums):
        """Telefon raqami (7+ xona) va vaqt majburiy; ichki raqam faqat nomzodlarni saralaydi — o'tkazilgan
        qo'ng'iroqda (1008 ko'tarib 1007 ga o'tkazgan) nomda 1008, oxirgi CDR qatorida 1007 bo'ladi.
        Nomda telefon bo'lmasa, barcha raqamlar mos kelishi shart."""
        phones = [n for n in nums if len(n) >= 7]
        required, optional = (phones, [n for n in nums if len(n) < 7]) if phones else (nums, [])
        best = None
        for minute in (int(when // 60) - 1, int(when // 60), int(when // 60) + 1):
            for epoch, (values, uniqueid, answered) in self.buckets.get(minute, ()):
                diff = abs(epoch - when)
                if diff > REC_MATCH_WINDOW_SEC:
                    continue
                hit = lambda n: any(number_match(n, v) for v in values)
                if not all(hit(n) for n in required):
                    continue
                score = (sum(not hit(n) for n in optional), diff, not answered)
                if best is None or score < best[0]:
                    best = (score, uniqueid)
        return best[1] if best else None


class Recorder(threading.Thread):
    """Audio yozuvlarni CRM'ga yuboradi (CRM ularni Telegram yopiq kanaliga saqlaydi). Alohida oqim: ko'p yozuvli
    navbat (birinchi ishga tushish) CDR yuborishni to'xtatib qo'ymasin."""

    def __init__(self, base, token, cdr=None, override=None):
        super().__init__(daemon=True)
        self.dir = os.environ.get("REC_DIR", "/var/spool/asterisk/monitor").rstrip("/")
        self.url = base + "/api/calls/recordings"
        self.token = token
        self.state_file = os.environ.get("REC_STATE_FILE", "/var/lib/pbx-agent/recordings.json")
        since = os.environ.get("REC_SINCE", "").strip()
        self.since = time.mktime(time.strptime(since, "%Y-%m-%d")) if since else 0
        self.ffmpeg = shutil.which("ffmpeg")
        self.done = self.load()
        self.index = CdrIndex(cdr or os.environ.get("CDR_FILE", "/var/log/asterisk/cdr-csv/Master.csv"), override)

    def load(self):
        try:
            with open(self.state_file) as f:
                return json.load(f)
        except (OSError, ValueError):
            return {}

    def save(self):
        os.makedirs(os.path.dirname(self.state_file) or ".", exist_ok=True)
        tmp = self.state_file + ".tmp"
        with open(tmp, "w") as f:
            json.dump(self.done, f)
        os.replace(tmp, self.state_file)

    def pending(self):
        now = time.time()
        out = []
        for root, _dirs, files in os.walk(self.dir):
            for name in files:
                full = os.path.join(root, name)
                rel = os.path.relpath(full, self.dir)
                ext = os.path.splitext(name)[1].lower()
                if ext not in AUDIO_MIME or rel in self.done:
                    continue
                try:
                    mtime = os.stat(full).st_mtime
                except OSError:
                    continue
                if mtime > now - REC_MIN_AGE_SEC or mtime < self.since:
                    continue
                out.append((mtime, rel, full, ext))
        # Yangilari birinchi va bo'lak-bo'lak: katta arxiv (birinchi ishga tushish) yuklanayotganda ham
        # yangi qo'ng'iroq yozuvi keyingi aylanishda (2–3 daqiqada) chiqadi
        return sorted(out, reverse=True)[:REC_BATCH]

    def encode(self, full, ext):
        """(bayt, mime, nom kengaytmasi). ffmpeg bo'lsa — mono Opus 24 kbit/s (nutq uchun yetarli)"""
        if self.ffmpeg and ext not in (".ogg", ".mp3"):
            with tempfile.NamedTemporaryFile(suffix=".ogg") as tmp:
                r = subprocess.run(
                    [self.ffmpeg, "-nostdin", "-loglevel", "error", "-y", "-i", full,
                     "-ac", "1", "-c:a", "libopus", "-b:a", "24k", "-application", "voip", tmp.name],
                    capture_output=True, timeout=600,
                )
                if r.returncode == 0:
                    with open(tmp.name, "rb") as f:
                        return f.read(), "audio/ogg", ".ogg"
                log("ffmpeg xatosi, asl fayl yuboriladi: %s" % r.stderr[:300].decode("utf-8", "replace"))
        with open(full, "rb") as f:
            return f.read(), AUDIO_MIME[ext], ext

    def send(self, rel, full, ext, uniqueid=None):
        data, mime, new_ext = self.encode(full, ext)
        if len(data) > REC_MAX_BYTES:
            log("yozuv 50 MB dan katta, yuborilmadi (serverda qoladi): %s" % rel)
            return {"skipped": "too_large"}
        name = os.path.splitext(os.path.basename(rel))[0] + new_ext
        headers = {"Content-Type": mime, "Authorization": "Bearer " + self.token, "User-Agent": "pbx-agent/1",
                   "X-Source-Path": urllib.parse.quote(rel), "X-File-Name": urllib.parse.quote(name)}
        if uniqueid:
            headers["X-Uniqueid"] = uniqueid
        req = urllib.request.Request(self.url, data=data, method="POST", headers=headers)
        with urllib.request.urlopen(req, timeout=300) as r:
            return json.loads(r.read() or b"{}")

    def resolve(self, rel, mtime):
        """(uniqueid | None, kutish kerakmi)"""
        if UNIQUEID_IN_NAME.search(os.path.basename(rel)):
            return None, False  # CRM nomdan oladi
        clues = name_clues(rel, mtime)
        if not clues:
            return None, False
        uniqueid = self.index.find(*clues)
        return uniqueid, uniqueid is None and time.time() - mtime < REC_MATCH_WAIT_SEC

    def run(self):
        if not os.path.isdir(self.dir):
            log("yozuvlar papkasi topilmadi, audio yuborilmaydi: %s" % self.dir)
            return
        log("audio yozuvlar: %s (ffmpeg: %s)" % (self.dir, "bor" if self.ffmpeg else "yo'q, asl fayl yuboriladi"))
        delay = REC_SCAN_SEC
        while True:
            try:
                files = self.pending()
                if files:
                    self.index.refresh()
                for mtime, rel, full, ext in files:
                    uniqueid, wait = self.resolve(rel, mtime)
                    if wait:
                        continue  # CDR qatori hali yozilmagan — keyingi aylanishda
                    try:
                        res = self.send(rel, full, ext, uniqueid)
                    except urllib.error.HTTPError as e:
                        if e.code not in (400, 413):
                            raise
                        res = {"rejected": e.code, "detail": e.read()[:200].decode("utf-8", "replace")}
                        log("CRM yozuvni qabul qilmadi: %s %s" % (rel, res))
                    self.done[rel] = res.get("id") or res.get("skipped") or res.get("rejected") or True
                    # Holat fayli katta arxivda ~1 MB: har 10 ta yozuvda saqlanadi (to'xtab qolsa takror
                    # yuborilganini CRM X-Source-Path bo'yicha tanib, qayta saqlamaydi)
                    if len(self.done) % 10 == 0:
                        self.save()
                    if "id" in res:
                        log("yozuv yuborildi: %s%s" % (rel, "" if uniqueid or UNIQUEID_IN_NAME.search(rel)
                                                       else " (qo'ng'iroq topilmadi)"))
                    time.sleep(REC_PACE_SEC)
                if files:
                    self.save()
                # To'liq bo'lak bo'lsa — arxiv davom etmoqda, kutmasdan keyingisi
                delay = 1 if len(files) == REC_BATCH else REC_SCAN_SEC
            except urllib.error.HTTPError as e:
                log("CRM xatosi (yozuv) %s: %s" % (e.code, e.read()[:300].decode("utf-8", "replace")))
                delay = min(delay * 2, 600)
            except (urllib.error.URLError, OSError, TimeoutError, subprocess.SubprocessError) as e:
                log("yozuv yuborilmadi: %s" % e)
                delay = min(delay * 2, 600)
            time.sleep(delay)


class AmiWatcher(threading.Thread):
    """Jonli kiruvchi qo'ng'iroq: Asterisk AMI hodisalari -> CRM /api/calls/live. Alohida oqim; AMI yoki CRM
    ishlamasa ham CDR va yozuvlar yuborilishi to'xtamaydi. Xabarlar navbat bilan (o'quvchi oqim tutilib qolmasin).
    Asterisk 12+ (DialBegin/DialEnd, Linkedid) va 11 (Dial SubEvent Begin/End) qo'llanadi."""

    def __init__(self, base, token, dry=False):
        super().__init__(daemon=True)
        self.url = base + "/api/calls/live"
        self.token = token
        self.dry = dry
        self.host = os.environ.get("AMI_HOST", "127.0.0.1")
        self.port = int(os.environ.get("AMI_PORT", "5038"))
        self.user = os.environ.get("AMI_USER", "").strip()
        self.secret = os.environ.get("AMI_SECRET", "")
        self.active = {}  # callId -> {"at", "answered"}
        self.outbox = queue.Queue(maxsize=500)

    # ---- CRM'ga yuborish ----
    def emit(self, event, call_id, number=None, ext=None):
        msg = {"event": event, "callId": call_id, "exts": [ext] if ext else []}
        if number:
            msg["number"] = number
        if self.dry:
            print(json.dumps(msg, ensure_ascii=False), flush=True)
            return
        try:
            self.outbox.put_nowait(msg)
        except queue.Full:
            pass  # CRM uzoq vaqt javob bermasa: eski jonli xabarning ma'nosi yo'q

    def sender(self):
        while True:
            msg = self.outbox.get()
            req = urllib.request.Request(
                self.url, data=json.dumps(msg).encode(), method="POST",
                headers={"Content-Type": "application/json", "Authorization": "Bearer " + self.token,
                         "User-Agent": "pbx-agent/1"},
            )
            try:
                with urllib.request.urlopen(req, timeout=10) as r:
                    r.read()
            except urllib.error.HTTPError as e:
                log("CRM xatosi (jonli) %s: %s" % (e.code, e.read()[:200].decode("utf-8", "replace")))
            except (urllib.error.URLError, OSError, TimeoutError) as e:
                log("jonli xabar yuborilmadi: %s" % e)

    # ---- AMI hodisalari ----
    def handle(self, ev):
        name = ev.get("event", "")
        sub = ev.get("subevent", "")
        now = time.time()
        for cid in [c for c, v in self.active.items() if now - v["at"] > 3600]:
            del self.active[cid]  # Hangup yo'qolgan bo'lsa ham xotira o'smasin
        call_id = ev.get("linkedid") or ev.get("uniqueid")
        if name == "DialBegin" or (name == "Dial" and sub == "Begin"):
            number = (ev.get("calleridnum") or "").strip()
            if len(digits(number)) < 7:
                return  # ichki yoki chiquvchi qo'ng'iroq
            dest = ev.get("destchannel") or ev.get("destination") or ""
            m = CHANNEL_PEER.match(dest)
            ext = m.group(1) if m else None
            if not call_id or not ext:
                return
            self.active.setdefault(call_id, {"at": now, "answered": False})
            self.emit("RING", call_id, number, ext)
        elif name == "DialEnd" or (name == "Dial" and sub == "End"):
            st = self.active.get(call_id)
            if not st or st["answered"] or ev.get("dialstatus") != "ANSWER":
                return
            m = CHANNEL_PEER.match(ev.get("destchannel") or ev.get("destination") or "")
            st["answered"] = True
            self.emit("ANSWER", call_id, ext=m.group(1) if m else None)
        elif name == "Hangup":
            # Asl (kiruvchi) kanal uzilganda: uning Uniqueid = Linkedid. Asterisk 11'da Linkedid yo'q — Uniqueid
            uid = ev.get("uniqueid")
            if uid in self.active and (not ev.get("linkedid") or ev.get("linkedid") == uid):
                del self.active[uid]
                self.emit("END", uid)

    def session(self):
        with socket.create_connection((self.host, self.port), timeout=10) as sock:
            sock.settimeout(None)
            f = sock.makefile("rb")
            banner = f.readline().decode("utf-8", "replace").strip()
            sock.sendall(("Action: Login\r\nUsername: %s\r\nSecret: %s\r\nEvents: call\r\n\r\n"
                          % (self.user, self.secret)).encode())
            block = {}
            logged = False
            while True:
                line = f.readline()
                if not line:
                    raise OSError("AMI ulanishi yopildi")
                line = line.decode("utf-8", "replace").rstrip("\r\n")
                if line:
                    k, _, v = line.partition(":")
                    block[k.strip().lower()] = v.strip()
                    continue
                if not block:
                    continue
                if not logged and "response" in block:
                    if block["response"] != "Success":
                        raise PermissionError("AMI login rad etildi: %s" % block.get("message", ""))
                    logged = True
                    log("AMI ulandi: %s (%s:%s)" % (banner, self.host, self.port))
                elif "event" in block:
                    self.handle(block)
                block = {}

    def run(self):
        if not self.dry:
            threading.Thread(target=self.sender, daemon=True).start()
        delay = 5
        while True:
            try:
                self.session()
            except PermissionError as e:
                log(str(e))
                delay = 300  # parol noto'g'ri: Asterisk'ni urinishlar bilan bezovta qilmaslik
            except (OSError, TimeoutError) as e:
                log("AMI'ga ulanib bo'lmadi: %s" % e)
                delay = min(delay * 2, 60)
            else:
                delay = 5
            if self.dry:
                return
            time.sleep(delay)


def dry_run():
    path = os.environ.get("CDR_FILE", "/var/log/asterisk/cdr-csv/Master.csv")
    cols = os.environ.get("CDR_COLUMNS", "").strip()
    override = [c.strip() for c in cols.split(",")] if cols else None
    with open(path, "rb") as f:
        lines = f.readlines()[-5:]
    for l in lines:
        print(json.dumps(parse_line(l, override), ensure_ascii=False, indent=2))
    rec = Recorder("", "", path, override)
    if not os.path.isdir(rec.dir):
        print("yozuvlar papkasi topilmadi: %s" % rec.dir)
        return
    rec.index.refresh()
    files = []
    for root, _dirs, names in os.walk(rec.dir):
        for name in names:
            full = os.path.join(root, name)
            if os.path.splitext(name)[1].lower() in AUDIO_MIME:
                files.append((os.stat(full).st_mtime, os.path.relpath(full, rec.dir)))
    print("\nyozuvlar (%s), oxirgi 10 tasi -> qo'ng'iroq UNIQUEID:" % rec.dir)
    for mtime, rel in sorted(files)[-10:]:
        uniqueid, _wait = rec.resolve(rel, mtime)
        print("  %s -> %s" % (rel, uniqueid or ("nomida" if UNIQUEID_IN_NAME.search(rel) else "TOPILMADI")))


if __name__ == "__main__":
    if "--dry-run" in sys.argv:
        dry_run()
    elif "--ami-test" in sys.argv:
        if not os.environ.get("AMI_USER", "").strip():
            sys.exit("AMI_USER va AMI_SECRET sozlanmagan")
        print("AMI hodisalari kutilmoqda (Ctrl+C — chiqish). Tashqi raqamdan ofisga qo'ng'iroq qiling:", flush=True)
        AmiWatcher("", "", dry=True).run()
    else:
        Agent().run()
