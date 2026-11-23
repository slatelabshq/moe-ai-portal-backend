export type ParsedRank = {
  id: string;
  score: number;
  why: string[];
};

function extractJson(raw: string): unknown {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const tryParse = (text: string) => {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return undefined;
    }
  };
  const direct = tryParse(cleaned);
  if (direct !== undefined) return direct;
  const start = cleaned.search(/[{[]/);
  if (start < 0) return null;
  const open = cleaned[start];
  const close = open === '{' ? '}' : ']';
  const end = cleaned.lastIndexOf(close);
  if (end <= start) return null;
  return tryParse(cleaned.slice(start, end + 1)) ?? null;
}

function asList(json: unknown): unknown[] {
  if (Array.isArray(json)) return json;
  if (!json || typeof json !== 'object') return [];
  const obj = json as Record<string, unknown>;
  if (Array.isArray(obj.schools)) return obj.schools;
  if (Array.isArray(obj.ranked)) return obj.ranked;
  return [];
}

/** Keep only candidate ids. Scores are clamped. Why bullets are capped at four. */
export function parseRankResult(
  raw: string,
  allowedIds: ReadonlySet<string>,
): ParsedRank[] {
  const list = asList(extractJson(raw));
  const seen = new Set<string>();
  const out: ParsedRank[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    if (!id || !allowedIds.has(id) || seen.has(id)) continue;
    const scoreNum = typeof row.score === 'number' ? row.score : Number(row.score);
    if (!Number.isFinite(scoreNum)) continue;
    const why = (Array.isArray(row.why) ? row.why : [])
      .filter((w): w is string => typeof w === 'string')
      .map((w) => w.replace(/\s+/g, ' ').trim())
      .filter((w) => w.length > 0 && w.length <= 220)
      .slice(0, 4);
    if (why.length < 2) continue;
    seen.add(id);
    out.push({
      id,
      score: Math.max(0, Math.min(100, Math.round(scoreNum))),
      why,
    });
  }
  return out;
}
