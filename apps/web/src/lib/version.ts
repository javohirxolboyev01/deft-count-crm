import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';

declare const __BUILD_ID__: string;

/** Tekshiruv oralig'i (tab ochiq turganda); tab qayta ko'rinsa ham darhol tekshiriladi */
const CHECK_MS = 5 * 60_000;
const TOAST_ID = 'new-version';

async function serverBuildId(): Promise<string | null> {
  try {
    const r = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = (await r.json()) as { id?: unknown };
    return typeof j.id === 'string' ? j.id : null;
  } catch {
    return null; // tarmoq uzilgan / deploy paytida — keyingi safar
  }
}

/**
 * Deploy'dan keyin ochiq turgan tab eski JS bilan ishlayveradi (operator kun bo'yi sahifani yangilamaydi).
 * Yangi versiya topilsa sahifa darhol yangilanmaydi — ochiq oynadagi yozilgan ma'lumot (masalan, raqam) yo'qolmasin:
 * «Yangilash» tugmali xabar chiqadi, boshqa bo'limga o'tilganda esa sahifa o'zi yangilanadi.
 */
export function useVersionCheck() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const outdated = useRef(false);
  const prevPath = useRef(pathname);

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    let stopped = false;
    const check = async () => {
      if (outdated.current || document.hidden) return;
      const id = await serverBuildId();
      if (stopped || !id || id === __BUILD_ID__) return;
      outdated.current = true;
      toast.info(t('app.newVersion'), {
        id: TOAST_ID,
        duration: Infinity,
        action: { label: t('app.reload'), onClick: () => window.location.reload() },
      });
    };
    const onVisible = () => !document.hidden && void check();
    const timer = window.setInterval(check, CHECK_MS);
    document.addEventListener('visibilitychange', onVisible);
    void check();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [t]);

  // Bo'lim almashganda (ochiq forma yo'q) — eski versiya bo'lsa yangi sahifa serverdan yuklanadi
  useEffect(() => {
    if (pathname === prevPath.current) return;
    prevPath.current = pathname;
    if (outdated.current) window.location.reload();
  }, [pathname]);
}

// Deploy'dan keyin eski hash'li lazy sahifa fayli serverda yo'q — sahifa yangilanadi (bir marta, sikl bo'lmasin)
if (import.meta.env.PROD) {
  window.addEventListener('vite:preloadError', (e) => {
    const key = 'preload-reload-at';
    const last = Number(sessionStorage.getItem(key) ?? 0);
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem(key, String(Date.now()));
    e.preventDefault();
    window.location.reload();
  });
}
