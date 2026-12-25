import type { RateVersion } from '@/lib/rates';

/** Tarif yang dipakai menghitung sebuah scan, dan apakah tarif itu resmi. */
export function RateNote({ version }: { version: RateVersion | undefined }) {
  return (
    <p className="text-xs text-ink-3">
      {version ? `Rates version ${version.revision}` : 'Default rates'}
      {version?.card.official ? ', depot tariff' : ', example prices and not the depot tariff'}
    </p>
  );
}
