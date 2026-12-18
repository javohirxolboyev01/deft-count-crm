import { useEffect, useRef } from 'react';
import { useSnow } from '@/lib/snow';
import { cn } from '@/lib/cn';

type Flake = { x: number; y: number; r: number; speed: number; drift: number; phase: number; opacity: number };

/**
 * Fonda yengil qor (Sozlamalar → Umumiy → Ko'rinish). Canvas butun ekran ustida, lekin
 * pointer-events: none — hech narsani bosishga xalaqit bermaydi. Tab yashirin bo'lsa animatsiya to'xtaydi.
 */
export function SnowEffect() {
  const { visible: enabled, overCards } = useSnow();
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!enabled || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let flakes: Flake[] = [];
    let raf: number | null = null;
    let last = 0;
    let w = 0;
    let h = 0;

    const make = (initial: boolean): Flake => {
      const r = Math.random() * 2.8 + 1.2; // ~1.5 baravar kattaroq
      return {
        x: Math.random() * w,
        y: initial ? Math.random() * h : -r * 2,
        r,
        speed: r * 11 + 12, // kattalashgani uchun tezlik avvalgidek qolsin
        drift: (Math.random() - 0.5) * 18,
        phase: Math.random() * Math.PI * 2,
        opacity: Math.random() * 0.5 + 0.35,
      };
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const target = Math.min(Math.round(w / 12), 140);
      while (flakes.length < target) flakes.push(make(true));
      flakes.length = target;
    };

    const frame = (ts: number) => {
      const dt = Math.min((ts - last) / 1000, 0.05);
      last = ts;
      // Yorug' rejimda oq qor ko'rinmaydi — ko'k rang, oq hoshiya bilan
      const light = !document.documentElement.classList.contains('dark');
      ctx.clearRect(0, 0, w, h);
      ctx.lineWidth = 0.8;
      for (const f of flakes) {
        f.phase += dt * 1.2;
        f.y += f.speed * dt;
        f.x += (f.drift + Math.sin(f.phase) * 14) * dt;
        if (f.y > h + 5 || f.x < -10 || f.x > w + 10) Object.assign(f, make(false));
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        if (light) {
          ctx.fillStyle = `rgba(96,160,230,${Math.min(f.opacity + 0.25, 1)})`;
          ctx.strokeStyle = 'rgba(255,255,255,.95)';
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillStyle = `rgba(255,255,255,${f.opacity})`;
          ctx.fill();
        }
      }
      raf = requestAnimationFrame(frame);
    };

    const run = () => {
      if (raf !== null) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    const pause = () => {
      if (raf !== null) cancelAnimationFrame(raf);
      raf = null;
    };
    const onVisibility = () => (document.hidden ? pause() : run());

    resize();
    run();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      pause();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      flakes = [];
    };
  }, [enabled]);

  if (!enabled) return null;
  // Kartalar ostida: manfiy z-index — body foni ustida, lekin barcha kontent (oq kartalar) ostida
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className={cn('pointer-events-none fixed inset-0 h-screen w-screen', overCards ? 'z-[60]' : '-z-[1]')}
    />
  );
}
