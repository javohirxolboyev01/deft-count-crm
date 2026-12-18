import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Input, PhoneInput } from '@/components/ui/input';
import { api } from '@/lib/api';
import { errorText } from '@/lib/errors';
import type { ClientCard, RelatedPerson } from '@/lib/types';

const blank: RelatedPerson = { name: '', phone: '' };
const clean = (rows: RelatedPerson[]) => rows.map((r) => ({ name: r.name.trim(), phone: r.phone.trim() })).filter((r) => r.name || r.phone);

/**
 * «Aloqador shaxslar» (V58): ijarachi (arendator) va boshqa aloqador shaxslar — ism (kimligi) + telefon, soni cheklanmaydi.
 * Asosiy formadan alohida karta va o'z «Saqlash» tugmasi: faqat relatedPersons yuboriladi (mas'ul shaxslar bilan aralashmaydi).
 * Ruxsat mijoz kartasi bilan bir xil: rahbar va mijoz buxgalteri (server ACCOUNTANT_FIELDS).
 */
export function ClientRelatedPersons({ client }: { client: ClientCard }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const initial = () => (client.relatedPersons?.length ? client.relatedPersons.map((r) => ({ ...r })) : [{ ...blank }]);
  const [rows, setRows] = useState<RelatedPerson[]>(initial);
  useEffect(() => setRows(initial()), [client.relatedPersons]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = JSON.stringify(clean(rows)) !== JSON.stringify(clean(client.relatedPersons ?? []));
  const save = useMutation({
    mutationFn: () => api.patch<ClientCard>(`/clients/${client.id}`, { relatedPersons: clean(rows) }),
    onSuccess: () => {
      toast.success(t('common.saved'));
      void qc.invalidateQueries({ queryKey: ['client', String(client.id)] });
    },
    onError: (e) => toast.error(errorText(e, t)),
  });
  const update = (i: number, patch: Partial<RelatedPerson>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const last = rows[rows.length - 1];

  return (
    <Card>
      <CardHeader title={t('clients.related')} />
      <form
        className="space-y-3 px-4 pb-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="hidden gap-2 text-sm font-medium text-ink sm:grid sm:grid-cols-[1fr_1fr_2.5rem]">
          <span>{t('clients.relatedName')}</span>
          <span>{t('clients.relatedPhone')}</span>
        </div>
        {rows.map((r, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_2.5rem] sm:items-center">
            <Input
              autoComplete="off"
              aria-label={`${t('clients.relatedName')} №${i + 1}`}
              placeholder={t('clients.relatedNamePlaceholder')}
              value={r.name}
              onChange={(e) => update(i, { name: e.target.value })}
            />
            <PhoneInput aria-label={`${t('clients.relatedPhone')} №${i + 1}`} value={r.phone} onChange={(v) => update(i, { phone: v })} />
            {rows.length > 1 || r.name || r.phone ? (
              <button
                type="button"
                title={t('clients.removeRelated')}
                aria-label={t('clients.removeRelated')}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                onClick={() => setRows(rows.length > 1 ? rows.filter((_, j) => j !== i) : [{ ...blank }])}
              >
                <X className="h-4 w-4" />
              </button>
            ) : (
              <span />
            )}
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            className="ml-1.5 inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-50 dark:text-brand-400 dark:hover:text-brand-300"
            disabled={!last.name.trim() && !last.phone.trim()}
            onClick={() => setRows([...rows, { ...blank }])}
          >
            <Plus className="h-4 w-4" />
            {t('clients.addRelated')}
          </button>
          <Button type="submit" disabled={!dirty || save.isPending}>{t('common.save')}</Button>
        </div>
      </form>
    </Card>
  );
}
