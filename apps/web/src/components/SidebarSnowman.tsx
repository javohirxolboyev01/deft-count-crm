import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Sidebardagi qorbobo (qor effekti bilan birga yoqiladi/o'chadi — Sozlamalar → Ko'rinish).
 * Shapkasiga mayda qor parchalari yog'adi: har biri tushgan joyida qatlamni qalinlashtiradi (qatlam
 * shapka shaklini kuzatadi, tik joydan sirg'anadi, asta tekislanadi). Qatlam ~FILL_SECONDS da to'lsa
 * ko'zini yumib boshini odamdek chapga-o'ngga burib silkitadi va qorni qoqib tashlaydi. Bosilsa ham darhol qoqadi. Animatsiya React render'siz — ref'lar orqali (rAF),
 * tab yashirin bo'lsa brauzer rAF'ni o'zi to'xtatadi.
 */
const FILL_SECONDS = 10;
const SHAKE_SECONDS = 1.4;
const GROUND_Y = 170;
const NECK = { x: 170, y: 100 }; // bosh shu nuqta atrofida silkinadi
// Shapka ustidagi qor qatlami: har 1px ustun uchun qalinlik (bosh koordinatalarida)
const COL_FROM = 152;
const COL_TO = 189;
const COLS = COL_TO - COL_FROM + 1;
const FULL_AVG = 5.8; // o'rtacha qalinlik shunga yetsa — silkitadi
const MAX_DEPTH = 11;
// Shapka qatlami ~FILL_SECONDS da to'lishi uchun kerakli "tushish" soni/soniya. Ko'rinadigan parchalar siyrak
// (umumiy qor effekti kabi, butun kenglikda) — ularning ozi shapkaga tushadi, qolgani mayda ko'rinmas qor
const HAT_HITS = (FULL_AVG * COLS) / 2.6 / FILL_SECONDS;
const FLAKE_RATE = 2.2; // ko'rinadigan parcha/soniya, butun sidebar kengligida
const VIEW_W = 228;
const HEAD_DY = 4; // bosh guruhi 4px pastga surilgan (koordinatalarni moslash uchun)
const fadeY = (x: number) => (x > 112 && x < 224 ? 160 : 167); // parcha shu chuqurlikda qorga singadi
const EYE_Y = 77;
const TURN_PX = 7; // bosh burilganda yuz (ko'z, burun, yonoq) shuncha px yonga suriladi
const TURN_HZ = 3.2; // odam boshini "yo'q" deb silkitish tezligi
const SVGNS = 'http://www.w3.org/2000/svg';
const INK = '#2a2526'; // ingichka qora kontur (qo'lda chizilgan rasm kabi)
const RED_EDGE = '#7d1813'; // qizil qismlar konturi
const SNOW_EDGE = '#7e97b4'; // qor sharlari konturi — qora emas, sovuq ko'kish (realroq)

type Clump = {
  c: SVGCircleElement;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gy: number;
  landed: boolean;
  life: number;
};

// Uyum ustidagi yaltiroq qor zarrachalari [x, y, r]
const SPARKLES: [number, number, number][] = [
  [124, 165, 0.8],
  [137, 161, 0.6],
  [151, 156, 0.9],
  [176, 152, 0.7],
  [198, 158, 0.8],
  [212, 163, 0.6],
  [60, 168, 0.7],
  [30, 166, 0.6],
  [95, 170, 0.8],
];

type Flake = { c: SVGCircleElement; x: number; y: number; vy: number; phase: number; drift: number; op: number };

// Shapka gumbazining ustki chizig'i: har ustun uchun eng yuqori y (yo'ldan o'lchanadi; bo'lmasa taxminiy)
function hatSurface(path: SVGPathElement | null): number[] {
  const top = new Array<number>(COLS).fill(Infinity);
  try {
    if (path && typeof path.getTotalLength === 'function') {
      const len = path.getTotalLength();
      for (let l = 0; l <= len; l += 0.25) {
        const pt = path.getPointAtLength(l);
        const i = Math.round(pt.x) - COL_FROM;
        if (i >= 0 && i < COLS && pt.y < top[i]) top[i] = pt.y;
      }
    }
  } catch {
    /* ignore */
  }
  return top.map((y, i) => {
    if (Number.isFinite(y)) return y;
    const x = COL_FROM + i; // zaxira: gumbazning taxminiy shakli
    return x < 167 ? 41 + ((167 - x) / 16) ** 2 * 16 : 41 - (x - 167) * 0.45;
  });
}

export function SidebarSnowman() {
  const { t } = useTranslation();
  const [bubble, setBubble] = useState(true);
  const head = useRef<SVGGElement>(null);
  const pile = useRef<SVGPathElement>(null);
  const dome = useRef<SVGPathElement>(null);
  const flakesG = useRef<SVGGElement>(null);
  const face = useRef<SVGGElement>(null);
  const eyesOpen = useRef<SVGGElement>(null);
  const eyesShut = useRef<SVGGElement>(null);
  const scarfTail = useRef<SVGGElement>(null);
  const armL = useRef<SVGGElement>(null);
  const armR = useRef<SVGGElement>(null);
  const partsG = useRef<SVGGElement>(null);
  const pressRef = useRef<() => void>(() => {});

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let time = 0;
    let acc = 0; // shapka ustidagi qor: 0..1 (qatlam o'rtacha qalinligidan)
    const surf = hatSurface(dome.current);
    const depth = new Float32Array(COLS); // har ustundagi qor qalinligi
    let flakes: Flake[] = [];
    let flakeDebt = 0;
    let dustDebt = 0;
    let lastD = '';

    // Parcha tushgan joyga qor qo'shadi; tik joyda (qiyalik katta) kamroq ushlanadi
    const deposit = (x: number) => {
      for (let i = 0; i < COLS; i++) {
        const d = COL_FROM + i - x;
        if (Math.abs(d) > 4) continue;
        const slope = Math.abs((surf[Math.min(i + 1, COLS - 1)] - surf[Math.max(i - 1, 0)]) / 2);
        const grip = 1 / (1 + slope * slope * 0.9);
        depth[i] = Math.min(MAX_DEPTH, depth[i] + 1.05 * Math.exp(-(d * d) / 4.5) * grip);
      }
    };
    // Qor asta o'tiradi: qo'shni ustunlar tekislanadi, chetlar yupqaroq
    const settle = (dt: number) => {
      const k = Math.min(0.45, dt * 3);
      let prev = depth[0];
      for (let i = 1; i < COLS - 1; i++) {
        const cur = depth[i];
        depth[i] = cur + k * 0.5 * (prev + depth[i + 1] - 2 * cur);
        prev = cur;
      }
      depth[0] *= 0.9;
      depth[COLS - 1] *= 0.9;
    };
    // Qatlam yo'li: ustki chiziq (yuza - qalinlik) va pastki chiziq (shapka yuzasi)
    const pileD = () => {
      let top = '';
      let bot = '';
      for (let i = 0; i < COLS; i++) {
        const x = COL_FROM + i;
        const h = depth[i];
        top += `${i ? 'L' : 'M'}${x} ${(surf[i] - h).toFixed(2)}`;
        bot = `L${x} ${(surf[i] + Math.min(0.9, h)).toFixed(2)}` + bot;
      }
      return `${top}${bot}Z`;
    };
    // Umumiy qor effekti (SnowEffect) bilan bir xil parcha: o'lcham, tezlik, yorug'/qorong'i rang
    const spawnFlake = () => {
      const g = flakesG.current;
      if (!g) return;
      const r = Math.random() * 1.6 + 0.9;
      const op = Math.random() * 0.5 + 0.35;
      const c = document.createElementNS(SVGNS, 'circle');
      c.setAttribute('r', r.toFixed(2));
      if (document.documentElement.classList.contains('dark')) {
        c.setAttribute('fill', '#fff');
      } else {
        c.setAttribute('fill', 'rgb(96,160,230)');
        c.setAttribute('stroke', 'rgba(255,255,255,.95)');
        c.setAttribute('stroke-width', '0.6');
      }
      g.appendChild(c);
      flakes.push({
        c,
        x: Math.random() * VIEW_W,
        y: -4,
        vy: r * 11 + 12,
        phase: Math.random() * Math.PI * 2,
        drift: (Math.random() - 0.5) * 18,
        op: document.documentElement.classList.contains('dark') ? op : Math.min(op + 0.25, 1),
      });
    };
    let shake: { t: number; released: boolean } | null = null;
    let blink = 0;
    let nextBlink = 2.5;
    let parts: Clump[] = [];

    const spawn = (amount: number) => {
      const g = partsG.current;
      if (!g) return;
      const n = Math.round(6 + amount * 12);
      for (let i = 0; i < n; i++) {
        const c = document.createElementNS(SVGNS, 'circle');
        c.setAttribute('r', (1.1 + Math.random() * (1.1 + amount * 1.5)).toFixed(2));
        c.setAttribute('fill', '#fff');
        c.setAttribute('stroke', '#a9c1dc');
        c.setAttribute('stroke-width', '0.5');
        g.appendChild(c);
        const x = NECK.x + (Math.random() - 0.5) * 34;
        const side = x < NECK.x ? -1 : 1; // shapkadan tashqariga otiladi
        parts.push({
          c,
          x,
          y: 42 + Math.random() * 14,
          vx: side * (40 + Math.random() * 60),
          vy: -30 - Math.random() * 50,
          gy: GROUND_Y - 1 + Math.random() * 5,
          landed: false,
          life: 0,
        });
      }
    };

    const startShake = () => {
      if (!shake) shake = { t: 0, released: false };
    };
    pressRef.current = () => {
      if (shake) return;
      acc = Math.max(acc, 0.35); // kam bo'lsa ham bir necha bo'lak uchsin
      startShake();
    };

    const frame = (ts: number) => {
      const dt = Math.min((ts - last) / 1000, 0.05);
      last = ts;
      time += dt;

      // ---- sidebar bo'ylab yog'ayotgan qor (shapkaga tushgani qatlamga qo'shiladi) ----
      flakeDebt += dt * FLAKE_RATE;
      while (flakeDebt >= 1) {
        flakeDebt -= 1;
        spawnFlake();
      }
      let hits = 0;
      for (let i = flakes.length - 1; i >= 0; i--) {
        const f = flakes[i];
        f.phase += dt * 1.2;
        f.y += f.vy * dt;
        f.x += (f.drift + Math.sin(f.phase) * 14) * dt;
        const col = Math.round(f.x) - COL_FROM;
        const ly = f.y - HEAD_DY; // bosh koordinatalarida
        const onHat = col >= 0 && col < COLS && ly > surf[col] - depth[col] - 6;
        if ((onHat && ly >= surf[col] - depth[col]) || f.y >= fadeY(f.x) || f.x < -6 || f.x > VIEW_W + 6) {
          if (onHat && !shake) {
            deposit(f.x);
            hits++;
          }
          f.c.remove();
          flakes.splice(i, 1);
          continue;
        }
        f.c.setAttribute('cx', f.x.toFixed(1));
        f.c.setAttribute('cy', f.y.toFixed(1));
        f.c.setAttribute('opacity', (f.op * Math.min(1, (f.y + 4) / 14)).toFixed(2)); // tepada asta paydo bo'ladi
      }
      // ko'rinmas mayda qor: shapka ~FILL_SECONDS da to'lsin (ko'rinadigan tushishlar hisobga olinadi)
      if (!shake) {
        dustDebt += dt * HAT_HITS - hits;
        while (dustDebt >= 1) {
          dustDebt -= 1;
          deposit(COL_FROM + Math.random() * (COLS - 1));
        }
      }
      settle(dt);
      let sum = 0;
      for (let i = 0; i < COLS; i++) sum += depth[i];
      acc = Math.min(1, sum / COLS / FULL_AVG);
      if (!shake && acc >= 1) startShake();

      let angle = Math.sin(time * 1.6) * 1.5; // yengil tebranish
      let dy = Math.sin(time * 1.7) * 0.7;
      let arms = Math.sin(time * 1.3) * 2;
      let closed = false;
      let yaw = 0; // -1..1: bosh chapga/o'ngga burilgan

      if (shake) {
        shake.t += dt;
        const p = shake.t / SHAKE_SECONDS;
        const env = Math.pow(1 - Math.min(p, 1), 1.3);
        const w = Math.sin(shake.t * Math.PI * 2 * TURN_HZ);
        // 2D'da burilish: yuz bosh ichida yonga suriladi (pastda), bosh esa ozgina qiyshayib, siljiydi
        yaw = w * env;
        angle = w * 6 * env;
        dy -= Math.abs(w) * 1 * env;
        arms += w * 8 * env;
        closed = p < 0.85;
        if (!shake.released && shake.t > 0.1) {
          shake.released = true;
          spawn(acc);
        }
        // qoqilgan qor tez kamayadi (silkinish bilan uchib ketadi)
        if (shake.released) for (let i = 0; i < COLS; i++) depth[i] *= Math.exp(-dt / 0.12);
        if (shake.t >= SHAKE_SECONDS) {
          shake = null;
          depth.fill(0);
        }
      }

      nextBlink -= dt;
      if (nextBlink <= 0) {
        blink = 0.14;
        nextBlink = 2.2 + Math.random() * 3.5;
      }
      if (blink > 0) blink -= dt;

      head.current?.setAttribute(
        'transform',
        `translate(${(yaw * 1.5).toFixed(2)} ${dy.toFixed(2)}) rotate(${angle.toFixed(2)} ${NECK.x} ${NECK.y})`,
      );
      // yuz burilgan tomonga suriladi va perspektivadan torayadi (bosh chetidan kesiladi)
      face.current?.setAttribute(
        'transform',
        `translate(${(NECK.x + yaw * TURN_PX).toFixed(2)} 0) scale(${(1 - Math.abs(yaw) * 0.14).toFixed(3)} 1) translate(${-NECK.x} 0)`,
      );
      scarfTail.current?.setAttribute(
        'transform',
        `rotate(${(Math.sin(time * 2.1) * 3 + angle * 0.3).toFixed(2)} 158 104)`,
      );
      armL.current?.setAttribute('transform', `rotate(${arms.toFixed(2)} 149 113)`);
      armR.current?.setAttribute('transform', `rotate(${(-arms).toFixed(2)} 191 113)`);
      if (eyesOpen.current) {
        eyesOpen.current.style.display = closed ? 'none' : '';
        eyesOpen.current.setAttribute(
          'transform',
          `translate(0 ${EYE_Y}) scale(1 ${blink > 0 ? 0.15 : 1}) translate(0 ${-EYE_Y})`,
        );
      }
      if (eyesShut.current) eyesShut.current.style.display = closed ? '' : 'none';
      if (pile.current) {
        const d = pileD();
        if (d !== lastD) {
          pile.current.setAttribute('d', d);
          lastD = d;
        }
      }

      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        if (!p.landed) {
          p.vy += 420 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.y >= p.gy) {
            p.y = p.gy;
            p.landed = true;
          }
        } else p.life += dt;
        p.c.setAttribute('cx', p.x.toFixed(1));
        p.c.setAttribute('cy', p.y.toFixed(1));
        p.c.setAttribute('opacity', (p.landed ? Math.max(0, 1 - p.life / 0.9) : 1).toFixed(2));
        if (p.landed && p.life > 0.9) {
          p.c.remove();
          parts.splice(i, 1);
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      parts.forEach((p) => p.c.remove());
      parts = [];
      flakes.forEach((f) => f.c.remove());
      flakes = [];
    };
  }, []);

  const press = () => {
    setBubble(false);
    pressRef.current();
  };

  return (
    // Past ekranda (menyu sig'masin) yashiriladi
    <div className="-mx-1 mb-2 select-none [@media(max-height:820px)]:hidden">
      <svg viewBox="0 0 228 182" className="block h-auto w-full" role="img" aria-label={t('settings.snowman')}>
        <defs>
          {/* Qor shari: chap-yuqoridan yorug'lik, o'ng-pastda sovuq ko'k soya */}
          <radialGradient id="sm-snow" cx=".34" cy=".28" r=".9">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset=".42" stopColor="#f6faff" />
            <stop offset=".72" stopColor="#d2e2f2" />
            <stop offset=".93" stopColor="#9bbcdd" />
            <stop offset="1" stopColor="#84a9d0" />
          </radialGradient>
          <radialGradient id="sm-red" cx=".35" cy=".3" r=".9">
            <stop offset="0" stopColor="#ff6a52" />
            <stop offset=".55" stopColor="#e3352b" />
            <stop offset="1" stopColor="#a91d17" />
          </radialGradient>
          <linearGradient id="sm-scarf" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f2473a" />
            <stop offset="1" stopColor="#b3221b" />
          </linearGradient>
          <radialGradient id="sm-pom" cx=".38" cy=".32" r=".8">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset=".6" stopColor="#f6efe9" />
            <stop offset="1" stopColor="#d9c6b8" />
          </radialGradient>
          <linearGradient id="sm-wood" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#8a5a36" />
            <stop offset="1" stopColor="#4f3019" />
          </linearGradient>
          <linearGradient id="sm-ground" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#f7faff" />
            <stop offset=".5" stopColor="#e3edf8" />
            <stop offset="1" stopColor="#bfd3ea" />
          </linearGradient>
          {/* Donador qor teksturasi: mayda ko'kish dog'lar */}
          <filter id="sm-tex" x="0" y="0" width="1" height="1">
            <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="7" result="n" />
            <feColorMatrix
              in="n"
              type="matrix"
              values="0 0 0 0 .55  0 0 0 0 .66  0 0 0 0 .82  1.6 0 0 0 -.78"
              result="speck"
            />
            <feComposite in="speck" in2="SourceGraphic" operator="in" result="s" />
            <feMerge>
              <feMergeNode in="SourceGraphic" />
              <feMergeNode in="s" />
            </feMerge>
          </filter>
          {/* Momiq chet (popuk, qor uyumi) */}
          <filter id="sm-fluff" x="-20%" y="-20%" width="140%" height="140%">
            <feTurbulence type="fractalNoise" baseFrequency="1.4" numOctaves="1" seed="3" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" xChannelSelector="R" yChannelSelector="G" />
          </filter>
          <filter id="sm-blur" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="1.6" />
          </filter>
          <clipPath id="sm-clip-head">
            <ellipse cx={NECK.x} cy="81" rx="21" ry="19" />
          </clipPath>
          <clipPath id="sm-clip-mid">
            <ellipse cx={NECK.x} cy="116" rx="23" ry="18" />
          </clipPath>
          <clipPath id="sm-clip-bot">
            <ellipse cx={NECK.x} cy="150" rx="31" ry="24" />
          </clipPath>
          <clipPath id="sm-clip-brim">
            <rect x="145" y="62" width="50" height="9" rx="4.5" />
          </clipPath>
        </defs>

        {bubble && (
          <g className="pointer-events-none">
            <path
              d="M72 2C106 0 140 10 141 34C142 56 129 67 112 69L134 81L98 71C62 75 5 70 4 36C3 11 36 4 72 2Z"
              fill="#fff"
              stroke={INK}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <g
              textAnchor="middle"
              fontSize="10"
              fontWeight="700"
              fill="#2b2628"
              fontFamily="'Comic Sans MS','Comic Neue','Chalkboard SE',cursive"
            >
              {(['snowmanBubble1', 'snowmanBubble2', 'snowmanBubble3', 'snowmanBubble4'] as const).map((k, i) => (
                <text key={k} x="72" y={18 + i * 13}>
                  {t(`settings.${k}`)}
                </text>
              ))}
            </g>
          </g>
        )}

        <g className="cursor-pointer" onPointerDown={press}>
          {/* novda qo'llar (shoxchali) va to'qilgan qo'lqoplar */}
          <g ref={armL}>
            <path
              d="M151 112C145 118 140 126 136 134"
              fill="none"
              stroke="url(#sm-wood)"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <path
              d="M143 121l-6.5-3.5M139.5 127l-2.5-5"
              fill="none"
              stroke="#5c3a20"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
            <Mitten x={133} y={140} flip={false} />
          </g>
          <g ref={armR}>
            <path
              d="M189 112C195 118 200 126 204 134"
              fill="none"
              stroke="url(#sm-wood)"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <path
              d="M197 121l6.5-3.5M200.5 127l2.5-5"
              fill="none"
              stroke="#5c3a20"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
            <Mitten x={207} y={140} flip />
          </g>

          {/* o'rta va pastki shar: tekstura + ustidagi qismdan tushgan yumshoq soya */}
          <Ball cx={NECK.x} cy={116} rx={23} ry={18} clip="sm-clip-mid" shadowY={101} shadowRx={20} />
          <Ball cx={NECK.x} cy={150} rx={31} ry={24} clip="sm-clip-bot" shadowY={131} shadowRx={21} />
          <Coal cx={NECK.x} cy={120} r={3.3} seed={1} />
          <Coal cx={NECK.x + 0.5} cy={139} r={3.5} seed={2} />
          <Coal cx={NECK.x} cy={156} r={3.4} seed={3} />

          {/* bosh: shapka va qor bilan birga silkinadi; 4px pastda — o'rta shar bilan sharf ostida tutashadi */}
          <g transform="translate(0 4)">
            <g ref={head}>
              <Ball cx={NECK.x} cy={81} rx={21} ry={19} clip="sm-clip-head" shadowY={64} shadowRx={20} />
              <g clipPath="url(#sm-clip-head)">
                <g ref={face}>
                  <g ref={eyesOpen}>
                    {/* og'iz yo'q — xursandlik ko'zda: pastdan yoy bo'lib kulib turgan ko'mir ko'zlar ◠ ◠ */}
                    <path
                      d="M159.6 78.6C160.2 73.6 165.8 73.6 166.4 78.6C165.2 77 160.8 77 159.6 78.6Z"
                      fill="#1f1a1b"
                      stroke="#1f1a1b"
                      strokeWidth=".8"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M173.6 78.6C174.2 73.6 179.8 73.6 180.4 78.6C179.2 77 174.8 77 173.6 78.6Z"
                      fill="#1f1a1b"
                      stroke="#1f1a1b"
                      strokeWidth=".8"
                      strokeLinejoin="round"
                    />
                    <circle cx="162" cy="75.6" r=".55" fill="#fff" opacity=".6" />
                    <circle cx="176" cy="75.6" r=".55" fill="#fff" opacity=".6" />
                  </g>
                  {/* silkinayotganda qattiq yumilgan ko'zlar > < */}
                  <g
                    ref={eyesShut}
                    style={{ display: 'none' }}
                    fill="none"
                    stroke="#231d1e"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  >
                    <path d="M160.5 74.5l5 2.5l-5 2.5M179.5 74.5l-5 2.5l5 2.5" strokeLinejoin="round" />
                  </g>
                  <ellipse cx="158.5" cy="83" rx="3.6" ry="2.2" fill="#ff8fa3" opacity=".45" filter="url(#sm-blur)" />
                  <ellipse cx="181.5" cy="83" rx="3.6" ry="2.2" fill="#ff8fa3" opacity=".45" filter="url(#sm-blur)" />
                  {/* yaltiroq qizil burun */}
                  <ellipse
                    cx={NECK.x + 0.6}
                    cy="85.6"
                    rx="3.6"
                    ry="1.4"
                    fill="#6f8aa8"
                    opacity=".35"
                    filter="url(#sm-blur)"
                  />
                  <circle cx={NECK.x} cy="83" r="3.5" fill="url(#sm-red)" stroke={RED_EDGE} strokeWidth=".7" />
                  <circle cx={NECK.x - 1.2} cy="81.7" r="1" fill="#fff" opacity=".85" />
                </g>
              </g>

              {/* to'qilgan qizil shapka */}
              <path
                ref={dome}
                d="M151 65C150 51 157 43 167 41C176 39 183 37 188 30L195 29C195 37 191 45 190 53L190 65Z"
                fill="url(#sm-red)"
                stroke={RED_EDGE}
                strokeWidth="1"
                strokeLinejoin="round"
              />
              <path
                d="M155 58C163 55 179 55 188 57M154 51C163 47 178 47 188 49M159 45C167 41 177 41 186 42"
                fill="none"
                stroke="#a3201a"
                strokeWidth=".8"
                opacity=".55"
              />
              <path
                d="M163 45C170 43 180 40 186 35"
                fill="none"
                stroke="#ff9a85"
                strokeWidth="1.4"
                strokeLinecap="round"
                opacity=".6"
              />
              <g filter="url(#sm-fluff)">
                <circle cx="194" cy="26" r="6.6" fill="url(#sm-pom)" stroke="#b9a596" strokeWidth=".8" />
              </g>
              {/* qovurg'ali manjet */}
              <rect
                x="145"
                y="62"
                width="50"
                height="9"
                rx="4.5"
                fill="url(#sm-red)"
                stroke={RED_EDGE}
                strokeWidth="1"
              />
              <g clipPath="url(#sm-clip-brim)" stroke="#a3201a" strokeWidth=".9" opacity=".6">
                {Array.from({ length: 16 }, (_, i) => (
                  <path key={i} d={`M${148 + i * 3} 62v9`} />
                ))}
              </g>
              <path d="M149 64H191" stroke="#ff9a85" strokeWidth="1.2" strokeLinecap="round" opacity=".55" />

              {/* shapka ustida to'planayotgan qor qatlami (yo'li har kadrda hisoblanadi) va yog'ayotgan parchalar */}
              <path
                ref={pile}
                d=""
                fill="url(#sm-snow)"
                stroke="#c8d8ea"
                strokeWidth=".5"
                strokeLinejoin="round"
                filter="url(#sm-fluff)"
              />
            </g>
          </g>

          {/* to'qilgan sharf: bo'yin aylanasi, yo'llar va popukli osilgan uchi */}
          <ellipse cx={NECK.x} cy="111" rx="21" ry="3.2" fill="#5d7fa6" opacity=".35" filter="url(#sm-blur)" />
          <path
            d="M148 98C158 104 182 104 192 98L193 106C182 113 158 113 147 106Z"
            fill="url(#sm-scarf)"
            stroke={RED_EDGE}
            strokeWidth="1"
            strokeLinejoin="round"
          />
          <path
            d="M150 101.5C161 106.5 179 106.5 190 101.5"
            fill="none"
            stroke="#fff"
            strokeWidth="1.1"
            opacity=".75"
          />
          <path d="M149 104C160 109.5 180 109.5 191 104" fill="none" stroke="#8f1813" strokeWidth=".8" opacity=".5" />
          <g ref={scarfTail}>
            <path
              d="M156 104C153 114 150 124 149 134L159 135C160 125 162 115 164 106Z"
              fill="url(#sm-scarf)"
              stroke={RED_EDGE}
              strokeWidth="1"
              strokeLinejoin="round"
            />
            <path d="M150.5 124.5l9.5 1M150 128.5l9.4 1" stroke="#fff" strokeWidth="1.1" opacity=".75" />
            <path d="M159 109L154 132" stroke="#8f1813" strokeWidth=".8" opacity=".45" />
            <path
              d="M150 134.5l-.6 3.6M152.5 134.7l-.3 3.7M155 134.9v3.7M157.5 135l.3 3.5"
              stroke="#c42a20"
              strokeWidth="1.1"
              strokeLinecap="round"
            />
          </g>
        </g>

        {/* qor to'shama: qorbobo atrofida uyum bo'lib ko'tariladi va tagini ko'madi — bitta yaxlit shakl, tana oldida */}
        <g className="pointer-events-none">
          <path
            d="M0 182V168C30 160 60 169 90 166C102 165 110 163 116 161C122 155 131 154 141 157C147 148 161 148 168 153C175 146 191 147 196 155C206 152 215 156 220 161C223 164 226 166 228 167V182Z"
            fill="url(#sm-ground)"
            stroke="#c3d2e4"
            strokeWidth="1"
            strokeLinejoin="round"
            filter="url(#sm-tex)"
          />
          {/* qorbobodan uyumga tushgan soya va uyum chuqurchalari */}
          <ellipse cx="190" cy="166" rx="18" ry="4" fill="#7b9fc8" opacity=".3" filter="url(#sm-blur)" />
          <path
            d="M141 160q8 3 16 0M170 157q9 3 18 0"
            fill="none"
            stroke="#a9c1dc"
            strokeWidth="1.2"
            strokeLinecap="round"
            opacity=".7"
          />
          <path
            d="M130 162q6-4 12-2M156 155q6-3 11 0M182 154q6-3 11 0M205 160q5-2 9 1"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1.6"
            strokeLinecap="round"
            opacity=".9"
          />
          {/* yaltiroq qor zarrachalari */}
          <g fill="#fff">
            {SPARKLES.map(([x, y, r], i) => (
              <circle key={i} cx={x} cy={y} r={r} opacity=".9" />
            ))}
          </g>
        </g>
        <g ref={partsG} className="pointer-events-none" />
        <g ref={flakesG} className="pointer-events-none" />
      </svg>
    </div>
  );
}

/** Qor shari: gradient + tekstura, chap-yuqorida yorug' chet, tepadagi qismdan tushgan soya */
function Ball({
  cx,
  cy,
  rx,
  ry,
  clip,
  shadowY,
  shadowRx,
}: {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  clip: string;
  shadowY: number;
  shadowRx: number;
}) {
  return (
    <g>
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="url(#sm-snow)" filter="url(#sm-tex)" />
      <g clipPath={`url(#${clip})`}>
        <ellipse cx={cx + 2} cy={shadowY} rx={shadowRx} ry={4.5} fill="#5d7fa6" opacity=".38" filter="url(#sm-blur)" />
        <path
          d={`M${cx - rx * 0.78} ${cy - ry * 0.1}A${rx * 0.86} ${ry * 0.86} 0 0 1 ${cx - rx * 0.1} ${cy - ry * 0.8}`}
          fill="none"
          stroke="#fff"
          strokeWidth="2"
          strokeLinecap="round"
          opacity=".9"
          filter="url(#sm-blur)"
        />
      </g>
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke={SNOW_EDGE} strokeWidth="1" />
    </g>
  );
}

/** Notekis ko'mir bo'lagi (doim bir xil shakl — seed bo'yicha) */
function Coal({ cx, cy, r, seed }: { cx: number; cy: number; r: number; seed: number }) {
  const pts = Array.from({ length: 7 }, (_, i) => {
    const a = (i / 7) * Math.PI * 2 + seed;
    const k = 0.78 + (((seed * 13 + i * 29) % 10) / 10) * 0.32;
    return `${(cx + Math.cos(a) * r * k).toFixed(2)},${(cy + Math.sin(a) * r * k).toFixed(2)}`;
  });
  return (
    <g>
      <polygon points={pts.join(' ')} fill="#1f1a1b" stroke="#3b3536" strokeWidth=".4" strokeLinejoin="round" />
      <circle cx={cx - r * 0.35} cy={cy - r * 0.38} r={r * 0.28} fill="#fff" opacity=".45" />
    </g>
  );
}

/** To'qilgan qo'lqop: kaft, bosh barmoq va manjet */
function Mitten({ x, y, flip }: { x: number; y: number; flip: boolean }) {
  const s = flip ? -1 : 1;
  return (
    <g transform={`translate(${x} ${y}) scale(${s} 1)`}>
      <ellipse cx="-4.3" cy="-2.5" rx="2.3" ry="3" fill="url(#sm-red)" stroke={RED_EDGE} strokeWidth=".8" />
      <ellipse cx="0" cy="0.5" rx="5.6" ry="6.3" fill="url(#sm-red)" stroke={RED_EDGE} strokeWidth=".8" />
      <rect x="-4.6" y="-7.4" width="9.2" height="3.4" rx="1.5" fill="#b8231c" stroke={RED_EDGE} strokeWidth=".7" />
      <path d="M-2.8 -7.2v3M-.9 -7.2v3M1 -7.2v3M2.9 -7.2v3" stroke="#e8564a" strokeWidth=".6" />
      <circle cx="-1.8" cy="-1.5" r="1.3" fill="#fff" opacity=".35" />
    </g>
  );
}
