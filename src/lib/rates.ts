import type { RateCard } from '@/types/cdd';
import { DEFAULT_RATE_CARD } from '@/lib/iso6346';
import { SaveError } from '@/lib/inspections';
import { BACKGROUND, SessionEnded } from '@/lib/messages';

/* Tarif di database. Setiap perubahan menjadi versi baru, jadi harga scan lama tidak ikut berubah. */

type Rules = Omit<RateCard, 'currency'>;

export interface RateVersion {
  id: string;
  revision: number;
  since: string;
  by: string;
  active: boolean;
  card: RateCard;
}

export interface Rates {
  canEdit: boolean;
  versions: RateVersion[];
}

interface RatesRow {
  can_edit: boolean;
  versions: { id: string; revision_no: number; rules: Partial<Rules>; effective_at: string; created_by: string; active: boolean }[];
}

/** Versi pertama dibuat sebelum aturan ini lengkap, jadi bagian yang belum ada memakai nilai bawaan. */
const toCard = (rules: Partial<Rules>): RateCard => ({
  ...DEFAULT_RATE_CARD,
  ...rules,
  ratesPerCm2Idr: { ...DEFAULT_RATE_CARD.ratesPerCm2Idr, ...rules.ratesPerCm2Idr },
  severityMultiplier: { ...DEFAULT_RATE_CARD.severityMultiplier, ...rules.severityMultiplier },
  areaLimits: { ...DEFAULT_RATE_CARD.areaLimits, ...rules.areaLimits },
  measure: { ...DEFAULT_RATE_CARD.measure, ...rules.measure },
});

const toRates = (row: RatesRow): Rates => ({
  canEdit: row.can_edit,
  versions: row.versions.map((v) => ({
    id: v.id, revision: v.revision_no, since: v.effective_at, by: v.created_by, active: v.active, card: toCard(v.rules),
  })),
});

export async function fetchRates(): Promise<Rates> {
  const res = await fetch('/api/data/rates', { cache: 'no-store', headers: BACKGROUND });
  if (res.status === 401) throw new SessionEnded();
  if (!res.ok) throw new Error(`Gagal memuat tarif (${res.status})`);
  return toRates(await res.json());
}

const FAILURE: Record<number, string> = {
  401: 'Your session has ended. Sign in again.',
  403: 'Only a supervisor or admin can change the rates.',
  409: 'Someone else changed the rates while you were editing. Discard your changes to see theirs.',
  422: 'Check the values. Size limits must go up from one row to the next, and prices cannot be negative.',
};

export async function saveRates(baseId: string, card: RateCard): Promise<Rates> {
  const { ratesPerCm2Idr, severityMultiplier, areaLimits, rustLimitPct, minimumIdr, measure, official } = card;
  const res = await fetch('/api/data/rates', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ base_id: baseId, rules: { ratesPerCm2Idr, severityMultiplier, areaLimits, rustLimitPct, minimumIdr, measure, official } }),
  }).catch(() => null);
  if (!res?.ok) throw new SaveError(res ? (FAILURE[res.status] ?? `The server returned an error (${res.status}).`) : 'The server could not be reached.');
  return toRates(await res.json());
}
