import { CurrencyCode, DefectItem, DefectType, RateCard } from '@/types/cdd';
import { DEFAULT_MEASURE_RULES, assessMeasured } from '@/lib/measure';

const CHAR_VALUES: Record<string, number> = {
  A: 10, B: 12, C: 13, D: 14, E: 15, F: 16, G: 17, H: 18, I: 19, J: 20,
  K: 21, L: 23, M: 24, N: 25, O: 26, P: 27, Q: 28, R: 29, S: 30, T: 31,
  U: 32, V: 34, W: 35, X: 36, Y: 37, Z: 38,
};

export interface IsoValidationResult {
  normalized: string;
  isValidFormat: boolean;
  isCheckDigitValid: boolean;
  expectedCheckDigit: number | null;
}

/**
 * Validates an ISO 6346 container number (4 letters + 6 digits + 1 check digit).
 */
export function validateIso6346(rawId: string): IsoValidationResult {
  const clean = rawId.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const formatMatch = /^[A-Z]{4}\d{7}$/.test(clean);
  if (!formatMatch) {
    return {
      normalized: clean,
      isValidFormat: false,
      isCheckDigitValid: false,
      expectedCheckDigit: null,
    };
  }

  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const ch = clean[i];
    const val = i < 4 ? (CHAR_VALUES[ch] ?? 0) : Number.parseInt(ch, 10);
    sum += val * Math.pow(2, i);
  }
  const remainder = sum % 11;
  const expected = remainder === 10 ? 0 : remainder;
  const actual = Number.parseInt(clean[10], 10);

  return {
    normalized: `${clean.slice(0, 4)} ${clean.slice(4, 10)} ${clean[10]}`,
    isValidFormat: true,
    isCheckDigitValid: expected === actual,
    expectedCheckDigit: expected,
  };
}

export function mapIsoCodeMeta(isoCode: string): { capacity: string; containerType: string } {
  const code = isoCode.trim().toUpperCase();
  if (!code) return { capacity: '', containerType: '' };
  const lenChar = code[0];
  const typeChar = code[2];

  const capacity =
    lenChar === '1' ? '10ft' :
    lenChar === '2' ? '20ft' :
    lenChar === '4' ? '40ft' :
    lenChar === 'L' || code.startsWith('45') ? '45ft' : '40ft';

  const containerType =
    typeChar === 'R' ? 'Reefer' :
    typeChar === 'T' ? 'Tank' :
    typeChar === 'U' ? 'Open Top' :
    typeChar === 'P' ? 'Flat Rack' : 'Dry';

  return { capacity, containerType };
}

/** "22G1, 20ft dry", or "ISO code not recorded" when the database has none. */
export function describeIso(insp: { isoCode: string; capacity: string; containerType: string }): string {
  if (!insp.isoCode) return 'ISO code not recorded';
  return `${insp.isoCode}, ${insp.capacity} ${insp.containerType.toLowerCase()}`;
}

export const CURRENCY_RATES_FROM_IDR: Record<CurrencyCode, { symbol: string; factor: number }> = {
  IDR: { symbol: 'Rp', factor: 1 },
  USD: { symbol: '$', factor: 1 / 16000 },
  INR: { symbol: 'Rs.', factor: 1 / 190 },
};

export const DEFAULT_RATE_CARD: RateCard = {
  currency: 'IDR',
  ratesPerCm2Idr: {
    DENT: 135,
    DEFORMATION: 210,
    RUST: 95,
    SCRATCH: 65,
    CRACK: 185,
    HOLE: 320,
    STAIN: 45,
    SEAL_ANOMALY: 250000,
  },
  severityMultiplier: {
    SLIGHTLY: 0.75,
    MINOR: 1.0,
    MODERATE: 1.45,
    MAJOR: 2.1,
  },
  areaLimits: { dentModerateCm2: 600, dentMajorCm2: 2500, rustModerateCm2: 800, rustMajorCm2: 3000 },
  rustLimitPct: 10,
  minimumIdr: 0,
  official: false,
  measure: DEFAULT_MEASURE_RULES,
};

type Priced = Pick<DefectItem, 'type' | 'severity' | 'areaCm2' | 'lengthCm' | 'depthMm' | 'toMetal' | 'unconfirmed'>;

/** Harga satu kerusakan, dan cara menghitungnya untuk ditampilkan. */
export function priceDefect(d: Priced, rateCard: RateCard): { cost: number; how: string } {
  if (d.unconfirmed) return { cost: 0, how: 'No price until a person confirms it' };
  const measured = assessMeasured(d, rateCard.measure);
  const { factor } = CURRENCY_RATES_FROM_IDR[rateCard.currency];
  // Dibulatkan per kerusakan, supaya jumlah barisnya selalu sama dengan totalnya
  const price = (idr: number) => (rateCard.currency === 'IDR' ? Math.round(idr) : idr * factor);
  if (measured) {
    return { cost: price(measured.costIdr), how: `By ${measured.basis}, ${measured.belowMinimum ? `normal wear, ${measured.reason}` : measured.reason}` };
  }
  const rate = rateCard.ratesPerCm2Idr[d.type];
  if (d.type === 'SEAL_ANOMALY') return { cost: price(rate), how: 'Fixed charge' };
  const multiplier = rateCard.severityMultiplier[d.severity];
  const byArea = d.areaCm2 * rate * multiplier;
  if (byArea > 0 && byArea < rateCard.minimumIdr) return { cost: price(rateCard.minimumIdr), how: 'Minimum price' };
  const number = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return { cost: price(byArea), how: `${number(d.areaCm2)} cm² × Rp ${number(rate)} × ${number(multiplier)}` };
}

export const calculateDefectCost = (d: Priced, rateCard: RateCard) => priceDefect(d, rateCard).cost;

export function formatCurrency(amount: number, currency: CurrencyCode): string {
  const { symbol } = CURRENCY_RATES_FROM_IDR[currency];
  if (currency === 'IDR') {
    return `${symbol} ${Math.round(amount).toLocaleString('id-ID')}`;
  }
  return `${symbol} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** One colour per damage class, so colour alone says what was found; how bad it is, is written out. */
export function getDefectColor(type: DefectType): {
  stroke: string;
  bg: string;
  text: string;
  badge: string;
} {
  // Strokes are drawn over photos, so they stay saturated; the classes
  // read apart on blue, white, grey and rust-brown containers alike.
  if (type === 'HOLE') {
    return {
      stroke: '#ff5a47',
      bg: 'rgba(224, 48, 30, 0.22)',
      text: '#c42b1c',
      badge: 'bg-stop-50 text-stop border-stop/30',
    };
  }
  if (type === 'DENT' || type === 'DEFORMATION') {
    return {
      stroke: '#ff9a3d',
      bg: 'rgba(242, 106, 27, 0.22)',
      text: '#b9500f',
      badge: 'bg-signal-50 text-signal-700 border-signal/30',
    };
  }
  if (type === 'RUST') {
    return {
      stroke: '#14b8d4',
      bg: 'rgba(20, 184, 212, 0.22)',
      text: '#0e7490',
      badge: 'bg-cyan-50 text-cyan-800 border-cyan-600/30',
    };
  }
  if (type !== 'SCRATCH') {
    return {
      stroke: '#c3cbd6',
      bg: 'rgba(195, 203, 214, 0.3)',
      text: '#475569',
      badge: 'bg-yard text-ink-2 border-line-strong',
    };
  }
  return {
    stroke: '#facc15',
    bg: 'rgba(250, 204, 21, 0.24)',
    text: '#854d0e',
    badge: 'bg-yellow-50 text-yellow-800 border-yellow-600/30',
  };
}
