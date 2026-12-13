export const SECTIONS = new Set(['LF', 'NS', 'FW', 'GR', 'WR', 'MIX']);

export type WrongItem = {
  id: string;
  word: string;
  ko: string;
  section: string;
  day: number | null;
  misses: number;
};

export type StoredSession = {
  id: string;
  section: string;
  unitKey: string;
  unitLabel: string;
  startedAt: string;
  finishedAt: string;
  seoulDate: string;
  durationSec: number;
  questionCount: number;
  correctCount: number;
  accuracy: number | null;
  wrongItems: WrongItem[];
  kind: 'test' | 'listen' | 'spell';
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function seoulDate(ms: number): string {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hourCycle: 'h23',
  });
  const map: Record<string, string> = {};
  for (const part of fmt.formatToParts(new Date(ms))) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
}

function clip(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return clean.length > max ? clean.slice(0, max) : clean;
}

function wrongItems(value: unknown, fallbackSection: string): WrongItem[] | null {
  if (!Array.isArray(value) || value.length > 40) return null;
  const out: WrongItem[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const row = item as Record<string, unknown>;
    const id = clip(row.id, 40);
    const word = clip(row.word, 180);
    if (!id || !word) return null;
    const section = typeof row.section === 'string' && SECTIONS.has(row.section) ? row.section : fallbackSection;
    const day = Number.isInteger(row.day) && (row.day as number) >= 0 && (row.day as number) <= 40 ? (row.day as number) : null;
    const misses = Number.isInteger(row.misses) && (row.misses as number) >= 1 && (row.misses as number) <= 10 ? (row.misses as number) : 1;
    out.push({ id, word, ko: clip(row.ko, 180), section, day, misses });
  }
  return out;
}

export function validateSession(raw: unknown, now = Date.now()): StoredSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.id !== 'string' || !UUID.test(row.id)) return null;
  if (typeof row.section !== 'string' || !SECTIONS.has(row.section)) return null;
  const unitKey = clip(row.unitKey, 40);
  const unitLabel = clip(row.unitLabel, 80);
  if (!unitKey || !unitLabel) return null;
  if (typeof row.startedAt !== 'string' || typeof row.finishedAt !== 'string') return null;
  const started = Date.parse(row.startedAt);
  const finished = Date.parse(row.finishedAt);
  if (!Number.isFinite(started) || !Number.isFinite(finished) || finished < started) return null;
  if (finished < Date.parse('2024-01-01T00:00:00.000Z') || finished > now + 86400000) return null;
  let durationSec = Math.round((finished - started) / 1000);
  if (durationSec > 7200) durationSec = 7200;
  const kind = row.kind === 'listen' ? 'listen' : row.kind === 'test' ? 'test' : row.kind === 'spell' ? 'spell' : null;
  if (!kind) return null;
  if (!Number.isInteger(row.questionCount) || !Number.isInteger(row.correctCount)) return null;
  const questionCount = row.questionCount as number;
  const correctCount = row.correctCount as number;
  if (kind === 'listen') {
    if (questionCount !== 0 || correctCount !== 0) return null;
  } else if (questionCount < 1 || questionCount > 40 || correctCount < 0 || correctCount > questionCount) {
    return null;
  }
  const items = wrongItems(row.wrongItems, row.section);
  if (!items) return null;
  if (kind === 'listen' && items.length) return null;
  return {
    id: row.id.toLowerCase(),
    section: row.section,
    unitKey,
    unitLabel,
    startedAt: new Date(started).toISOString(),
    finishedAt: new Date(finished).toISOString(),
    seoulDate: seoulDate(finished),
    durationSec,
    questionCount,
    correctCount,
    accuracy: questionCount > 0 ? Math.round((correctCount / questionCount) * 100) : null,
    wrongItems: items,
    kind,
  };
}

export async function codesMatch(provided: string, expected: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(normalizeCode(provided))),
    crypto.subtle.digest('SHA-256', enc.encode(normalizeCode(expected))),
  ]);
  return crypto.subtle.timingSafeEqual(left, right);
}

export async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
