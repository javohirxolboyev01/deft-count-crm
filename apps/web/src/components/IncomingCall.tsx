import { Phone, PhoneIncoming, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { cn } from '@/lib/cn';
import { showDesktopNotification } from '@/lib/desktopNotify';
import { fmtDateTime } from '@/lib/time';
import type { CallLiveEvent } from '@/lib/types';
import { dispositionText, fmtCallDuration } from './CallLog';
import { Button } from './ui/button';

/**
 * Jonli kiruvchi qo'ng'iroq (AMI, rahbar qarori 2026-12-14): jiringlayotgan xodim va rahbarlar ekranining
 * markazida karta — kim qo'ng'iroq qilyapti (mijoz / lead / noma'lum raqam). Mijoz kartasi o'zi ochilmaydi
 * (ish sahifasi almashib ketmasin), faqat "Kartani ochish" tugmasi. Ko'tarilsa boshqalarda "Ko'tardi: X" (8 s),
 * ko'targan xodimda suhbat davomida va tugagach 15 s turadi; hech kim ko'tarmay tugasa darhol yopiladi.
 */

/** O'zbekiston raqami +998 90 123 45 67 ko'rinishida; boshqasi o'zgarmaydi */
export function formatCallNumber(raw: string) {
  let d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('998')) d = d.slice(3);
  else if (d.length === 10 && d.startsWith('0')) d = d.slice(1);
  if (d.length !== 9) return raw;
  return `+998 ${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 7)} ${d.slice(7)}`;
}

type Ring = Extract<CallLiveEvent, { type: 'call-ring' }>;
export interface ActiveCall {
  ring: Ring;
  state: 'ringing' | 'mine' | 'other' | 'ended';
  answeredBy: string | null;
}

const HIDE_OTHER_MS = 8000;
const HIDE_ENDED_MS = 15000;

export function useIncomingCalls(myId: number | undefined) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [calls, setCalls] = useState<ActiveCall[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const remove = useCallback((callId: string) => {
    clearTimeout(timers.current.get(callId));
    timers.current.delete(callId);
    setCalls((cs) => cs.filter((c) => c.ring.callId !== callId));
  }, []);
  const removeLater = useCallback(
    (callId: string, ms: number) => {
      clearTimeout(timers.current.get(callId));
      timers.current.set(callId, setTimeout(() => remove(callId), ms));
    },
    [remove],
  );
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const onCall = useCallback(
    (e: CallLiveEvent) => {
      if (e.type === 'call-ring') {
        setCalls((cs) => [...cs.filter((c) => c.ring.callId !== e.callId), { ring: e, state: 'ringing', answeredBy: null }]);
        // CRM oynasi orqada bo'lsa — kompyuter bildirishnomasi ham
        if (document.hidden || !document.hasFocus()) {
          const name = e.client?.name ?? e.lead?.name ?? t('calls.live.unknown');
          showDesktopNotification({ title: `${t('calls.live.incoming')}: ${name}`, body: formatCallNumber(e.number), tag: `call-${e.callId}` });
        }
        return;
      }
      setCalls((cs) => {
        const c = cs.find((x) => x.ring.callId === e.callId);
        if (!c) return cs;
        if (e.type === 'call-answered') {
          const mine = !!e.userId && e.userId === myId;
          if (!mine) removeLater(e.callId, e.userName ? HIDE_OTHER_MS : 0);
          return cs.map((x) => (x === c ? { ...x, state: mine ? 'mine' : 'other', answeredBy: e.userName } : x));
        }
        // call-end: o'zi gaplashgan bo'lsa yana 15 s (kartani ochishga ulgurish uchun), boshqalarda yopiladi
        if (c.state === 'mine') {
          removeLater(e.callId, HIDE_ENDED_MS);
          return cs.map((x) => (x === c ? { ...x, state: 'ended' } : x));
        }
        if (c.state === 'other') return cs; // "Ko'tardi: X" o'z vaqtida yopiladi
        clearTimeout(timers.current.get(e.callId));
        return cs.filter((x) => x !== c);
      });
    },
    [myId, removeLater, t],
  );

  const open = useCallback(
    (c: ActiveCall) => {
      const href = c.ring.client ? (c.ring.client.canOpen ? `/clients/${c.ring.client.id}` : null) : c.ring.lead ? `/leads?lead=${c.ring.lead.id}` : null;
      if (href) navigate(href);
      remove(c.ring.callId);
    },
    [navigate, remove],
  );

  return { calls, onCall, dismiss: remove, open };
}

export function IncomingCallCards({
  calls,
  dismiss,
  open,
}: {
  calls: ActiveCall[];
  dismiss: (callId: string) => void;
  open: (c: ActiveCall) => void;
}) {
  const { t } = useTranslation();
  // Esc — eng oxirgi kartani yopadi
  useEffect(() => {
    if (!calls.length) return;
    const last = calls[calls.length - 1].ring.callId;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && dismiss(last);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [calls, dismiss]);
  if (!calls.length) return null;

  return createPortal(
    <div className="fixed inset-0 z-[70] flex animate-fade-in flex-col items-center justify-center gap-4 bg-black/40 p-4" onMouseDown={() => dismiss(calls[calls.length - 1].ring.callId)}>
      {calls.map((c) => {
        const { ring } = c;
        const name = ring.client?.name ?? ring.lead?.name ?? t('calls.live.unknown');
        const canOpen = ring.client ? ring.client.canOpen : !!ring.lead;
        const sub = ring.client
          ? ring.client.accountantName
            ? t('calls.live.accountant', { name: ring.client.accountantName })
            : t('calls.live.noAccountant')
          : ring.lead
            ? t('calls.live.lead', { status: t(`leads.status.${ring.lead.status}`) })
            : null;
        const ringing = c.state === 'ringing';
        const status =
          c.state === 'ringing'
            ? t('calls.live.ringing')
            : c.state === 'mine'
              ? t('calls.live.talking')
              : c.state === 'ended'
                ? t('calls.live.ended')
                : t('calls.live.answeredBy', { name: c.answeredBy });
        return (
          <div
            key={ring.callId}
            role="alertdialog"
            aria-label={`${t('calls.live.incoming')}: ${name}`}
            className="relative w-full max-w-sm animate-pop-in overflow-hidden rounded-2xl bg-white shadow-2xl"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => dismiss(ring.callId)}
              aria-label={t('common.close')}
              className="absolute right-3 top-3 z-10 rounded-md text-on-brand/80 transition hover:text-on-brand active:scale-90"
            >
              <X className="h-5 w-5" />
            </button>
            <div className="flex flex-col items-center bg-brand-500 px-6 pb-5 pt-6 text-on-brand dark:bg-brand-700">
              <div className="relative mb-3 flex h-16 w-16 items-center justify-center">
                {ringing && <span className="absolute inset-0 animate-ping rounded-full bg-white/40" />}
                <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-white/20">
                  {ringing ? <PhoneIncoming className="h-8 w-8" /> : <Phone className="h-8 w-8" />}
                </span>
              </div>
              <div className="text-xs font-medium uppercase tracking-wider text-on-brand/80">{t('calls.live.incoming')}</div>
            </div>
            <div className="flex flex-col items-center px-6 pb-6 pt-5 text-center">
              <div className={cn('break-words text-xl font-semibold text-foreground', !ring.client && !ring.lead && 'text-gray-500')}>{name}</div>
              {ring.client?.contactPerson && (
                <div className="mt-1 text-base font-medium text-gray-700">
                  {t('calls.live.contact', { name: ring.client.contactPerson })}
                </div>
              )}
              <div className="mt-1 text-lg tabular-nums text-gray-700">{formatCallNumber(ring.number)}</div>
              {sub && <div className="mt-1 text-sm text-gray-500">{sub}</div>}
              {ring.lastCall && <LastCall call={ring.lastCall} />}
              <div
                className={cn(
                  'mt-4 rounded-full px-3 py-1 text-xs font-medium',
                  ringing ? 'bg-brand-50 text-brand-700 dark:bg-brand-900/50 dark:text-brand-200' : 'bg-gray-100 text-gray-600',
                )}
              >
                {status}
              </div>
              <div className="mt-5 flex w-full gap-3">
                <Button variant="outline" className="flex-1" onClick={() => dismiss(ring.callId)}>
                  {t('common.close')}
                </Button>
                {canOpen && (
                  <Button className="flex-1" onClick={() => open(c)}>
                    {t('calls.live.open')}
                  </Button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>,
    document.body,
  );
}

/** Oldingi qo'ng'iroq: qachon, yo'nalish, kim gaplashgan, qancha (javobsiz — qizil) */
function LastCall({ call }: { call: NonNullable<Ring['lastCall']> }) {
  const { t } = useTranslation();
  const missed = call.disposition !== 'ANSWERED';
  const parts = [t(`calls.dir.${call.direction}`), call.userName, missed ? null : fmtCallDuration(call.billsec)].filter(Boolean);
  return (
    <div className="mt-3 w-full rounded-lg bg-gray-50 px-3 py-2 text-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-gray-500">{t('calls.lastCall')}</div>
      <div className="mt-0.5 text-gray-700">
        <span className="tabular-nums">{fmtDateTime(call.at)}</span>
        {parts.length > 0 && ` · ${parts.join(' · ')}`}
        {missed && <span className="text-overdue"> · {dispositionText(call.disposition, t)}</span>}
      </div>
    </div>
  );
}
