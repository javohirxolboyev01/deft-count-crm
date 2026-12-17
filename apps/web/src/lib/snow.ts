import { useSyncExternalStore } from 'react';

// Qor effekti tanlovlari — faqat shu brauzerda (localStorage), serverga yozilmaydi: shaxsiy ko'rinish sozlamasi.
const KEY = 'snow-enabled';
// Qor kartalar ustidan ham yog'adimi (true) yoki faqat fonda, kartalar ostida (false)
const OVER_KEY = 'snow-over-cards';

function initialEnabled(): boolean {
  // TODO(tasdiqlash): standart — yoqilgan (preview'dagidek); "harakatni kamaytirish" yoqilgan tizimda o'chiq
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// TODO(tasdiqlash): standart — kartalar ustida (avvalgi ko'rinish o'zgarmasin)
const initialOver = () => true;

function read(key: string, fallback: () => boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    if (v !== null) return v === '1';
  } catch {
    /* ignore */
  }
  return fallback();
}

const state = {
  enabled: read(KEY, initialEnabled),
  overCards: read(OVER_KEY, initialOver),
};
// useSyncExternalStore uchun barqaror snapshot: faqat o'zgarganda yangi obyekt
let snapshot = { ...state };
const listeners = new Set<() => void>();

function emit() {
  snapshot = { ...state };
  listeners.forEach((l) => l());
}

function save(key: string, v: boolean) {
  try {
    localStorage.setItem(key, v ? '1' : '0');
  } catch {
    /* ignore */
  }
}

function setEnabled(v: boolean) {
  state.enabled = v;
  save(KEY, v);
  emit();
}

function setOverCards(v: boolean) {
  state.overCards = v;
  save(OVER_KEY, v);
  emit();
}

// Boshqa tabda o'zgartirilsa shu tab ham darhol yangilanadi
window.addEventListener('storage', (e) => {
  if (e.key === KEY) state.enabled = e.newValue === null ? initialEnabled() : e.newValue === '1';
  else if (e.key === OVER_KEY) state.overCards = e.newValue === null ? initialOver() : e.newValue === '1';
  else return;
  emit();
});

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useSnow() {
  const s = useSyncExternalStore(subscribe, () => snapshot);
  return { enabled: s.enabled, setEnabled, overCards: s.overCards, setOverCards };
}
