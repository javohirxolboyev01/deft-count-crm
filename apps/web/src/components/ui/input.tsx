import { ChevronDown, ChevronUp, Plus, X } from 'lucide-react';
import { forwardRef, useEffect, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

// WinPro input uslubi (my-winpro-admin/src/components/ui/input.tsx): teal chegara, fokusda 3px teal halqa
const base = cn(
  'w-full min-w-0 rounded-lg border border-brand-500 bg-white/80 px-3 text-sm shadow-sm outline-none transition-[color,box-shadow,border-color]',
  'selection:bg-brand-500 selection:text-on-brand placeholder:text-gray-500 dark:border-brand-800',
  'focus-visible:border-brand-500 focus-visible:ring-[3px] focus-visible:ring-brand-500/20 focus-visible:ring-offset-0 dark:focus-visible:border-brand-400 dark:focus-visible:ring-brand-400/30',
  'disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-red-500 aria-[invalid=true]:ring-red-500/20',
);

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input ref={ref} className={cn(base, 'h-10', className)} {...p} />
));
Input.displayName = 'Input';

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...p }, ref) => <textarea ref={ref} className={cn(base, 'min-h-20 py-2', className)} {...p} />,
);
Textarea.displayName = 'Textarea';

/** Parol: faqat raqam, 6–12 xona (server ham tekshiradi). Telefonda raqamli klaviatura ochiladi */
export const PIN_MIN = 6;
export const PIN_MAX = 12;
export const PinInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string; onChange: (pin: string) => void }>(
  ({ value, onChange, className, ...p }, ref) => (
    <input
      ref={ref}
      type="password"
      inputMode="numeric"
      autoComplete="new-password"
      pattern="[0-9]*"
      maxLength={PIN_MAX}
      className={cn(base, 'h-10 tracking-[0.3em]', className)}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, PIN_MAX))}
      {...p}
    />
  ),
);
PinInput.displayName = 'PinInput';

/**
 * O'zbekiston raqami: +998 90 123 45 67. '+998' bilan yoki 9 xonali yozilsa/qo'yilsa (paste) shu ko'rinishga keltiriladi.
 * Boshqa davlat raqami (+7…) o'zgartirilmaydi, faqat raqam va '+' qoladi.
 */
function formatPhone(part: string): string {
  const s = part.trim();
  let d = s.replace(/\D/g, '');
  if (!d) return '';
  if (s.startsWith('+') || d.length > 9) {
    if (!d.startsWith('998')) return `+${d}`;
    d = d.slice(3);
  }
  d = d.slice(0, 9);
  if (!d) return '';
  const g = [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean);
  return `+998 ${g.join(' ')}`;
}
/** multiple: bir nechta raqam vergul bilan (operator bazasi) */
export const formatPhones = (v: string, multiple = false) =>
  multiple ? v.split(',').map(formatPhone).join(', ') : formatPhone(v);

export function PhoneInput({
  value,
  onChange,
  multiple = false,
  ...p
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & { value: string; onChange: (v: string) => void; multiple?: boolean }) {
  const shown = formatPhones(value, multiple);
  if (!multiple) return <UzPhoneInput value={shown} onChange={onChange} {...p} />;
  return (
    <Input
      type="tel"
      inputMode="tel"
      autoComplete="off"
      placeholder="+998 90 123 45 67"
      {...p}
      value={shown}
      onChange={(e) => {
        let raw = e.target.value;
        // Backspace faqat bo'shliq/vergulni o'chirgan bo'lsa natija o'zgarmay qolardi: oxirgi ajratkich ham olinadi
        if (raw.length < shown.length && formatPhones(raw, multiple) === shown) raw = raw.replace(/\D+$/, '');
        onChange(formatPhones(raw, multiple));
      }}
    />
  );
}

const UZ = '+998 ';
/**
 * Bitta raqam: '+998' maydon ichida qotib turadi, foydalanuvchi faqat 90 123 45 67 qismini yozadi
 * (nima kiritishi bir qarashda tushunarli). Saqlanadigan qiymat o'zgarmaydi: '+998 90 123 45 67'.
 * '+' bilan boshlab boshqa davlat raqamini yozsa (yoki shunday qiymat kelsa) prefiks yashiriladi.
 */
function UzPhoneInput({
  value,
  onChange,
  className,
  ...p
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & { value: string; onChange: (v: string) => void }) {
  const uz = !value || value.startsWith(UZ);
  const inner = uz ? value.slice(UZ.length) : value;
  return (
    <div className="relative w-full min-w-0">
      {uz && (
        <span className={cn('pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm', p.disabled && 'opacity-50')}>+998</span>
      )}
      <Input
        type="tel"
        inputMode="tel"
        autoComplete="off"
        placeholder={uz ? '90 123 45 67' : undefined}
        {...p}
        className={cn(uz && 'pl-12', className)}
        value={inner}
        onChange={(e) => {
          let raw = e.target.value;
          // Backspace faqat bo'shliqni o'chirgan bo'lsa natija o'zgarmay qolardi: oxirgi ajratkich ham olinadi
          if (raw.length < inner.length) raw = raw.replace(/\D+$/, '');
          const digits = raw.replace(/\D/g, '');
          // Prefiks ko'rinib turganda: '+' bilan yozilgan yoki to'liq (998…) qo'yilgan raqam o'zicha, aks holda +998 ga qo'shiladi
          // (10-xona yozilsa chet raqamga aylanib ketmasin — 9 xonada to'xtaydi)
          const pasted998 = digits.length >= 12 && digits.startsWith('998');
          const full = !uz || raw.trim().startsWith('+') || pasted998 ? raw : digits ? `+998${digits}` : '';
          onChange(formatPhone(full));
        }}
      />
    </div>
  );
}

const splitList = (v: string) => {
  const parts = v.split(',').map((s) => s.trim()).filter(Boolean);
  return parts.length ? parts : [''];
};
const joinList = (rows: string[]) => rows.map((s) => s.trim()).filter(Boolean).join(', ');
/** Shundan ko'p qator bo'lsa ro'yxatni yig'ish mumkin; yig'ilganda birinchi COLLAPSED_ROWS tasi ko'rinadi */
const COLLAPSE_AFTER = 3;
const COLLAPSED_ROWS = 2;

/**
 * Bir nechta qiymat, har biri alohida maydonda (+ bilan qo'shiladi, soni cheklanmaydi — rahbar qarori 2026-12-17).
 * Qiymat bitta satr "a, b, c" bo'lib saqlanadi — bazada yangi jadval/ustun kerak emas.
 */
function ListInput({
  id,
  value,
  onChange,
  disabled,
  addLabel,
  removeLabel,
  renderItem,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  addLabel: string;
  removeLabel: string;
  renderItem: (p: { id?: string; 'aria-label'?: string; value: string; disabled?: boolean; onChange: (v: string) => void }) => React.ReactNode;
}) {
  const { t } = useTranslation();
  const [rows, setRows] = useState(() => splitList(value));
  // Odatda hammasi ochiq; ko'p bo'lsa foydalanuvchi yig'ib qo'yadi (rahbar talabi 2026-12-17)
  const [collapsed, setCollapsed] = useState(false);
  const canCollapse = rows.length > COLLAPSE_AFTER;
  const shown = canCollapse && collapsed ? rows.slice(0, COLLAPSED_ROWS) : rows;
  // Tashqaridan kelgan o'zgarish (karta yuklandi/qayta o'qildi) — o'zimiz yuborgan qiymatdan farq qilsa qatorlar yangilanadi
  const emitted = useRef(value);
  useEffect(() => {
    if (value !== emitted.current) {
      emitted.current = value;
      setRows(splitList(value));
    }
  }, [value]);
  const update = (next: string[]) => {
    setRows(next);
    emitted.current = joinList(next);
    onChange(emitted.current);
  };
  return (
    <div className="space-y-2">
      {shown.map((r, i) => (
        <div key={i} className="flex items-center gap-2">
          {renderItem({
            id: i === 0 ? id : undefined,
            'aria-label': i === 0 ? undefined : `№${i + 1}`,
            value: r,
            disabled,
            onChange: (v) => update(rows.map((x, j) => (j === i ? v : x))),
          })}
          {rows.length > 1 && !disabled && (
            <button
              type="button"
              title={removeLabel}
              aria-label={removeLabel}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
              onClick={() => update(rows.filter((_, j) => j !== i))}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      ))}
      {(canCollapse || !disabled) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {canCollapse && (
            <button
              type="button"
              aria-expanded={!collapsed}
              className="ml-1.5 inline-flex items-center gap-1 text-sm font-medium text-gray-500 hover:text-ink"
              onClick={() => setCollapsed(!collapsed)}
            >
              {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
              {collapsed ? t('common.showMore', { count: rows.length - COLLAPSED_ROWS }) : t('common.showLess')}
            </button>
          )}
          {!disabled && (
            <button
              type="button"
              className="ml-1.5 inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-50 dark:text-brand-400 dark:hover:text-brand-300"
              disabled={!rows[rows.length - 1].trim()}
              onClick={() => {
                // Yangi qator yashirin qolmasin
                setCollapsed(false);
                setRows([...rows, '']);
              }}
            >
              <Plus className="h-4 w-4" />
              {addLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

type ListProps = Omit<Parameters<typeof ListInput>[0], 'renderItem'>;

/** Bir nechta raqam: server fn_phone_keys har birini qo'ng'iroqlarga bog'laydi (V46) */
export const PhoneListInput = (p: ListProps) => <ListInput {...p} renderItem={(r) => <PhoneInput {...r} />} />;

/** Bir nechta mas'ul shaxs (FISh). Vergul ajratkich bo'lgani uchun ismda vergul yozilmaydi */
export const NameListInput = (p: ListProps) => (
  <ListInput
    {...p}
    renderItem={({ onChange, ...r }) => <Input autoComplete="off" {...r} onChange={(e) => onChange(e.target.value.replace(/,/g, ' '))} />}
  />
);

/** Butun son xonalarga ajratiladi (1,500,000 — jadvaldagi fmtMoney bilan bir xil); holatda faqat raqamlar turadi */
const groupDigits = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export function NumberInput({
  value,
  onChange,
  ...p
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & { value: string; onChange: (digits: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  // Formatlashdan keyin kursor joyi: o'ngidagi raqamlar soni saqlanadi (vergul qo'shilsa kursor oxiriga sakramaydi)
  const digitsRight = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || digitsRight.current == null) return;
    let pos = el.value.length;
    for (let n = digitsRight.current; n > 0 && pos > 0; pos--) if (/\d/.test(el.value[pos - 1])) n--;
    el.setSelectionRange(pos, pos);
    digitsRight.current = null;
  });
  return (
    <Input
      ref={ref}
      inputMode="numeric"
      autoComplete="off"
      {...p}
      value={groupDigits(value)}
      onChange={(e) => {
        let raw = e.target.value;
        const caret = e.target.selectionStart ?? raw.length;
        digitsRight.current = raw.slice(caret).replace(/\D/g, '').length;
        // Backspace faqat vergulni o'chirgan bo'lsa (raqamlar o'zgarmagan), undan oldingi raqam o'chiriladi
        if (raw.length < groupDigits(value).length && raw.replace(/\D/g, '') === value) {
          const i = raw.slice(0, caret).search(/\d(?=\D*$)/);
          if (i >= 0) raw = raw.slice(0, i) + raw.slice(i + 1);
        }
        onChange(raw.replace(/\D/g, '').replace(/^0+(?=\d)/, ''));
      }}
    />
  );
}

const labelCls = 'mb-1 ml-1.5 block text-sm font-medium text-gray-700';

export function Label({ children, htmlFor, className }: { children: React.ReactNode; htmlFor?: string; className?: string }) {
  return (
    <label htmlFor={htmlFor} className={cn(labelCls, className)}>
      {children}
    </label>
  );
}

/**
 * Yorliq + maydon. htmlFor berilmasa yorliq maydonni o'raydi (bog'lanish avtomatik).
 * group: bir nechta boshqaruv elementi (radio ro'yxati, qidiruv + natijalar) — fieldset/legend.
 */
export function Field({
  label,
  htmlFor,
  children,
  hint,
  error,
  group,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
  hint?: string;
  /** Maydon xatosi: izoh o'rnida qizil (ekran o'quvchiga ham aytiladi) */
  error?: string;
  group?: boolean;
}) {
  const hintEl = error ? (
    <p className="ml-1.5 mt-1 text-xs text-red-600 dark:text-red-400" role="alert">{error}</p>
  ) : (
    hint && <p className="ml-1.5 mt-1 text-xs text-gray-500">{hint}</p>
  );
  if (group) {
    return (
      <fieldset className="min-w-0">
        <legend className={labelCls}>{label}</legend>
        {children}
        {hintEl}
      </fieldset>
    );
  }
  if (htmlFor) {
    return (
      <div>
        <Label htmlFor={htmlFor}>{label}</Label>
        {children}
        {hintEl}
      </div>
    );
  }
  return (
    <div>
      <label className="block">
        <span className={labelCls}>{label}</span>
        {children}
      </label>
      {hintEl}
    </div>
  );
}

/** WinPro checkbox: 20px kvadrat, belgilanganda teal fon + oq belgi */
export function Checkbox({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cn('group inline-flex cursor-pointer items-center gap-3', disabled && 'cursor-not-allowed opacity-60')}>
      <span className="relative h-5 w-5 shrink-0">
        <input
          type="checkbox"
          className="peer h-5 w-5 cursor-pointer appearance-none rounded border border-gray-300 bg-white checked:border-transparent checked:bg-brand-500 disabled:cursor-not-allowed"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <svg
          className="pointer-events-none absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 peer-checked:block"
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          aria-hidden
        >
          <path d="M11.6666 3.5L5.24992 9.91667L2.33325 7" stroke="#ffffff" strokeWidth="1.94437" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="text-sm font-medium text-gray-800">{label}</span>
    </label>
  );
}
