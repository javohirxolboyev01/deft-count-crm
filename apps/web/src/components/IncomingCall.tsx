import { Briefcase, ChevronDown, Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Sparkles, User, Users } from 'lucide-react';
import { DateTime } from 'luxon';
import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { cn } from '@/lib/cn';
import { showDesktopNotification } from '@/lib/desktopNotify';
import { TZ } from '@/lib/time';
import type { CallLiveEvent } from '@/lib/types';
import { dispositionText, fmtCallDuration } from './CallLog';
import { Button } from './ui/button';

/**
 * Jonli kiruvchi qo'ng'iroq (AMI, rahbar qarori 2026-12-14): jiringlayotgan xodim va rahbarlar ekranining
 * o'ng pastki burchagida panel (2026-12-18: LinkedIn "Messaging" kabi — pastdan chiqadi, sarlavhasi bosilsa pastga
 * yig'iladi, fon qoraymaydi) — kim qo'ng'iroq qilyapti (mijoz / lead / noma'lum raqam). Mijoz kartasi o'zi ochilmaydi
 * (ish sahifasi almashib ketmasin), faqat "Kartani ochish" tugmasi — karta ochilganda ham modal turadi.
 * Modal faqat ikki holatda yopiladi (rahbar so'rovi 2026-12-18): server qo'ng'iroq tugaganini aytsa (call-end) yoki
 * xodim «Yopish» (qizil) tugmasini bossa. Fon, Esc va boshqa xodim ko'targani yopmaydi ("Ko'tardi: X" qo'ng'iroq tugaguncha ko'rinadi).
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
  state: 'ringing' | 'mine' | 'other';
  answeredBy: string | null;
  /** Yopilmoqda: pastga tushish animatsiyasi tugagach ro'yxatdan olinadi */
  leaving?: boolean;
}

/** call-down animatsiyasi davomiyligi (tailwind.config.js) */
const LEAVE_MS = 300;

export function useIncomingCalls(myId: number | undefined) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [calls, setCalls] = useState<ActiveCall[]>([]);

  // Darhol olib tashlanmaydi: avval pastga tushadi (LEAVE_MS), keyin ro'yxatdan chiqadi.
  // Shu orada xuddi shu qo'ng'iroq qayta jiringlasa — yangi yozuv (leaving'siz) qoladi
  const remove = useCallback((callId: string) => {
    setCalls((cs) => cs.map((c) => (c.ring.callId === callId ? { ...c, leaving: true } : c)));
    setTimeout(() => setCalls((cs) => cs.filter((c) => !(c.ring.callId === callId && c.leaving))), LEAVE_MS);
  }, []);

  const onCall = useCallback(
    (e: CallLiveEvent) => {
      if (e.type === 'call-ring') {
        setCalls((cs) => [
          ...cs.filter((c) => c.ring.callId !== e.callId),
          { ring: e, state: 'ringing', answeredBy: null },
        ]);
        // CRM oynasi orqada bo'lsa — kompyuter bildirishnomasi ham
        if (document.hidden || !document.hasFocus()) {
          const name = e.client?.name ?? e.lead?.name ?? t('calls.live.unknown');
          showDesktopNotification({
            title: `${t('calls.live.incoming')}: ${name}`,
            body: formatCallNumber(e.number),
            tag: `call-${e.callId}`,
          });
        }
        return;
      }
      // call-end — server qo'ng'iroq tugaganini aytdi: modal hammada darhol yopiladi
      if (e.type === 'call-end') return remove(e.callId);
      setCalls((cs) =>
        cs.map((x) =>
          x.ring.callId === e.callId
            ? { ...x, state: e.userId && e.userId === myId ? 'mine' : 'other', answeredBy: e.userName }
            : x,
        ),
      );
    },
    [myId, remove, t],
  );

  const open = useCallback(
    (c: ActiveCall) => {
      const href = c.ring.client
        ? c.ring.client.canOpen
          ? `/clients/${c.ring.client.id}`
          : null
        : c.ring.lead
          ? `/leads?lead=${c.ring.lead.id}`
          : null;
      // Modal yopilmaydi: suhbat davomida karta va qo'ng'iroq ma'lumoti birga ko'rinadi
      if (href) navigate(href);
    },
    [navigate],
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
  // Yig'ilgan panellar (faqat sarlavha ko'rinadi) — LinkedIn "Messaging" kabi, ekrandan olib qo'yish uchun
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setCollapsed((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  if (!calls.length) return null;

  // O'ng pastki burchakda, chat tugmasining chap tomonida; fon qoraymaydi — ish davom etadi
  return createPortal(
    <div className="pointer-events-none fixed bottom-0 left-2 right-2 z-[70] flex flex-row-reverse items-end gap-3 overflow-x-auto sm:left-auto sm:right-24">
      {calls.map((c) => {
        const { ring } = c;
        const isCollapsed = collapsed.has(ring.callId);
        const name = ring.client?.name ?? ring.lead?.name ?? t('calls.live.unknown');
        const canOpen = ring.client ? ring.client.canOpen : !!ring.lead;
        // Kim qo'ng'iroq qilyapti va kimniki — yorliqli qatorlar
        const person = ring.client?.contactPerson ?? ring.lead?.director;
        const facts: { icon: typeof User; label: string; value: string; muted?: boolean }[] = [];
        if (person) facts.push({ icon: User, label: t('calls.live.contactLabel'), value: person });
        if (ring.client?.relatedPerson)
          facts.push({ icon: Users, label: t('calls.live.relatedLabel'), value: ring.client.relatedPerson });
        if (ring.client)
          facts.push({
            icon: Briefcase,
            label: t('calls.live.accountantLabel'),
            value: ring.client.accountantName ?? t('calls.live.noAccountant'),
            muted: !ring.client.accountantName,
          });
        else if (ring.lead)
          facts.push({
            icon: Sparkles,
            label: t('calls.live.leadLabel'),
            value: t(`leads.status.${ring.lead.status}`),
          });
        const ringing = c.state === 'ringing';
        const status =
          c.state === 'ringing'
            ? t('calls.live.ringing')
            : c.state === 'mine'
              ? t('calls.live.talking')
              : t('calls.live.answeredBy', { name: c.answeredBy });
        return (
          <section
            key={ring.callId}
            role="alertdialog"
            aria-label={`${t('calls.live.incoming')}: ${name}`}
            className={cn(
              'pointer-events-auto w-[440px] max-w-full shrink-0 overflow-hidden rounded-t-2xl border border-b-0 border-gray-200 bg-white shadow-pop',
              c.leaving ? 'pointer-events-none animate-call-down' : 'animate-call-up',
            )}
          >
            {/* Sarlavha: doim ko'rinadi; bosilsa yig'iladi/ochiladi */}
            <div
              role="button"
              tabIndex={0}
              aria-expanded={!isCollapsed}
              onClick={() => toggle(ring.callId)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle(ring.callId))}
              className="flex cursor-pointer select-none items-center gap-3 bg-brand-500 px-4 py-3 text-on-brand dark:bg-brand-700"
            >
              <span className="relative flex h-11 w-11 shrink-0 items-center justify-center">
                {ringing && <span className="absolute inset-0 animate-ping rounded-full bg-white/40" />}
                <span className="relative flex h-11 w-11 items-center justify-center rounded-full bg-white/20">
                  {ringing ? <PhoneIncoming className="h-5 w-5" /> : <Phone className="h-5 w-5" />}
                </span>
                <span
                  className={cn(
                    'absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-brand-500 dark:border-brand-700',
                    ringing ? 'bg-amber-300' : c.state === 'mine' ? 'bg-emerald-400' : 'bg-white/60',
                  )}
                />
              </span>
              <div className="min-w-0 flex-1">
                <div className="line-clamp-2 break-words text-base font-semibold leading-tight" title={name}>
                  {name}
                </div>
                <div className="truncate text-xs text-on-brand/80">
                  {status} · <span className="tabular-nums">{formatCallNumber(ring.number)}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => (e.stopPropagation(), toggle(ring.callId))}
                aria-label={isCollapsed ? t('calls.live.expand') : t('calls.live.collapse')}
                title={isCollapsed ? t('calls.live.expand') : t('calls.live.collapse')}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-on-brand/80 transition hover:bg-white/15 hover:text-on-brand active:scale-90"
              >
                <ChevronDown className={cn('h-5 w-5 transition-transform duration-300', isCollapsed && 'rotate-180')} />
              </button>
            </div>

            {/* Tana: yig'ilganda balandligi 0 ga silliq tushadi (grid-rows 1fr -> 0fr) */}
            <div
              className={cn(
                'grid transition-[grid-template-rows] duration-300 ease-out',
                isCollapsed ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]',
              )}
            >
              <div className="min-h-0 overflow-hidden">
                <div className="max-h-[calc(100vh-140px)] overflow-y-auto px-4 pb-4 pt-3">
                  <div className="text-center text-xl font-medium tabular-nums tracking-wide text-brand-600 dark:text-brand-300">
                    {formatCallNumber(ring.number)}
                  </div>

                  {facts.length > 0 && (
                    <div className="mt-3 divide-y divide-gray-100 rounded-xl border border-gray-100">
                      {facts.map((f) => (
                        <div key={f.label} className="flex items-center gap-3 px-3 py-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600 dark:bg-brand-900/40 dark:text-brand-300">
                            <f.icon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-[11px] font-medium uppercase tracking-wide text-gray-500">{f.label}</div>
                            <div
                              className={cn(
                                'break-words text-sm font-medium text-gray-800',
                                f.muted && 'font-normal text-gray-500',
                              )}
                            >
                              {f.value}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {ring.lastCalls.length > 0 && <LastCalls calls={ring.lastCalls} />}

                  {/* Panel faqat shu tugma bilan (yoki qo'ng'iroq tugaganda) yopiladi */}
                  <div className="mt-4 flex gap-3">
                    <Button variant="danger" className="flex-1" onClick={() => dismiss(ring.callId)}>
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
            </div>
          </section>
        );
      })}
    </div>,
    document.body,
  );
}

/** Sana qisqa: "Bugun 09:34", "Kecha 11:34", undan eskisi "15.12 11:34" (Tashkent kunlari) */
function fmtCallWhen(iso: string, t: (k: string) => string) {
  const d = DateTime.fromISO(iso).setZone(TZ);
  const now = DateTime.now().setZone(TZ);
  const time = d.toFormat('HH:mm');
  if (d.hasSame(now, 'day')) return `${t('calls.live.today')} ${time}`;
  if (d.hasSame(now.minus({ days: 1 }), 'day')) return `${t('calls.live.yesterday')} ${time}`;
  return d.toFormat(d.hasSame(now, 'year') ? 'dd.MM HH:mm' : 'dd.MM.yyyy HH:mm');
}

/** Kompaniya bilan oxirgi qo'ng'iroqlar: yo'nalish belgisi, kim gaplashgan, qachon; o'ngda davomiylik yoki "javobsiz" */
function LastCalls({ calls }: { calls: Ring['lastCalls'] }) {
  const { t } = useTranslation();
  return (
    <div className="mt-4">
      <div className="mb-1.5 px-1 text-[11px] font-medium uppercase tracking-wide text-gray-500">
        {calls.length > 1 ? t('calls.lastCalls') : t('calls.lastCall')}
      </div>
      <ul className="divide-y divide-gray-100 rounded-xl border border-gray-100">
        {calls.map((call, i) => {
          const missed = call.disposition !== 'ANSWERED';
          const Icon = missed ? PhoneMissed : call.direction === 'IN' ? PhoneIncoming : PhoneOutgoing;
          return (
            <li key={i} className="flex items-center gap-3 px-3 py-2">
              <span
                title={t(`calls.dir.${call.direction}`)}
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                  missed
                    ? 'bg-red-50 text-overdue'
                    : call.direction === 'IN'
                      ? 'bg-indigo-50 text-indigo-600'
                      : 'bg-brand-50 text-brand-600 dark:bg-brand-900/40 dark:text-brand-300',
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-gray-800">
                  {call.userName ?? t(`calls.dir.${call.direction}`)}
                </div>
                <div className="text-xs tabular-nums text-gray-500">
                  {fmtCallWhen(call.at, t)}
                  {call.userName && ` · ${t(`calls.dir.${call.direction}`)}`}
                </div>
              </div>
              <div
                className={cn('shrink-0 text-sm tabular-nums', missed ? 'font-medium text-overdue' : 'text-gray-700')}
              >
                {missed ? dispositionText(call.disposition, t) : fmtCallDuration(call.billsec)}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
