import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { api } from './api';

/**
 * Qor effekti — firma bo'yicha bitta sozlama (rahbar so'rovi 2026-12-18, `GET/PUT /api/appearance`):
 * rahbar Sozlamalarda yoqadi/o'chiradi, hamma xodimda darhol o'zgaradi (SSE 'appearance' → shu kesh, lib/events.ts).
 * Oldin har brauzerda alohida (localStorage) edi.
 */
export interface Appearance {
  snow: boolean;
  snowOverCards: boolean;
}

export const appearanceKey = ['appearance'] as const;

// Server javobigacha (va xato bo'lsa) qor chiqmaydi: o'chirilgan bo'lsa bir zum ham ko'rinmasin
const OFF: Appearance = { snow: false, snowOverCards: true };

// "Harakatni kamaytirish" yoqilgan qurilmada qor ko'rsatilmaydi (sozlama yoqilgan bo'lsa ham)
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const subscribeMotion = (l: () => void) => {
  motionQuery.addEventListener('change', l);
  return () => motionQuery.removeEventListener('change', l);
};

// Eski shaxsiy tanlov endi ishlatilmaydi
try {
  localStorage.removeItem('snow-enabled');
  localStorage.removeItem('snow-over-cards');
} catch {
  /* ignore */
}

export function useSnow() {
  const qc = useQueryClient();
  const reduced = useSyncExternalStore(subscribeMotion, () => motionQuery.matches);
  const q = useQuery({ queryKey: appearanceKey, queryFn: () => api.get<Appearance>('/appearance'), staleTime: Infinity });
  const cur = q.data ?? OFF;
  // Faqat rahbar (server requireLeader). Optimistik: Switch darhol almashadi, xatoda qaytadi
  const save = useMutation({
    mutationFn: (patch: Partial<Appearance>) => api.put<Appearance>('/appearance', patch),
    onMutate: (patch) => {
      const before = qc.getQueryData<Appearance>(appearanceKey);
      qc.setQueryData<Appearance>(appearanceKey, { ...cur, ...patch });
      return { before };
    },
    onError: (_e, _p, ctx) => qc.setQueryData(appearanceKey, ctx?.before),
    onSuccess: (data) => qc.setQueryData(appearanceKey, data),
  });
  return {
    /** Sozlama qiymati (Sozlamalar sahifasidagi almashtirgich) */
    enabled: cur.snow,
    /** Shu qurilmada haqiqatan ko'rsatiladimi */
    visible: cur.snow && !reduced,
    overCards: cur.snowOverCards,
    setEnabled: (v: boolean) => save.mutate({ snow: v }),
    setOverCards: (v: boolean) => save.mutate({ snowOverCards: v }),
  };
}
