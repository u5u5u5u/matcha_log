import { sql, type Column } from "drizzle-orm";

// null means any number of characters, a number means that many single-character
// wildcards, and a string is an exact sequence (including escaped wildcards).
function likeTokens(pattern: string) {
  const tokens: (string | number | null)[] = [];
  let escaped = false;
  for (const ch of pattern) {
    const last = tokens.at(-1);
    if (!escaped && ch === "\\") {
      escaped = true;
    } else if (!escaped && ch === "%") {
      if (last !== null) tokens.push(null);
    } else if (!escaped && ch === "_") {
      if (typeof last === "number") tokens[tokens.length - 1] = last + 1;
      else tokens.push(1);
    } else {
      if (typeof last === "string") tokens[tokens.length - 1] = last + ch;
      else tokens.push(ch);
      escaped = false;
    }
  }
  return tokens;
}

// SQLite LIKE folds only ASCII and D1 limits its pattern to 50 UTF-8 bytes.
// Both app writes and migration retain Unicode-lowercased title/shop keys.
export function containsSearchTerm(foldedColumn: Column, term: string) {
  const folded = term.toLowerCase();
  if (!/[\\%_]/u.test(folded)) return sql`instr(${foldedColumn}, ${folded}) > 0`;
  const pattern = "%" + folded + "%";
  if (new TextEncoder().encode(pattern).length <= 50) {
    return sql`${foldedColumn} LIKE ${pattern} ESCAPE char(92)`;
  }

  const tokens = likeTokens(pattern);
  const literals = tokens.filter((token): token is string => typeof token === "string");
  const lengths = tokens.map(token => typeof token === "string" ? [...token].length : token ?? 0);
  const minLength = lengths.reduce((sum, n) => sum + n, 0);
  if (!literals.length) return sql`length(${foldedColumn}) >= ${minLength}`;

  // Discard rows missing the longest necessary literal before running the
  // matcher. Each transition advances either the text or token position. UNION
  // deduplicates states that adjacent wildcard matches could otherwise revisit.
  const longest = literals.reduce((a, b) => a.length >= b.length ? a : b);
  return sql`length(${foldedColumn}) >= ${minLength} AND instr(${foldedColumn}, ${longest}) > 0 AND EXISTS (
    WITH RECURSIVE tokens AS (SELECT key, type, value FROM json_each(${JSON.stringify(tokens)})),
    positions(pos, token) AS (
      VALUES (1, 0)
      UNION
      SELECT pos + CASE t.type WHEN 'null' THEN step WHEN 'integer' THEN t.value ELSE length(t.value) END,
             token + CASE WHEN t.type = 'null' AND step = 1 THEN 0 ELSE 1 END
      FROM positions JOIN tokens t ON t.key = token CROSS JOIN (SELECT 0 AS step UNION ALL SELECT 1)
      WHERE (t.type = 'null' AND (step = 0 OR pos <= length(${foldedColumn})))
         OR (step = 0 AND t.type = 'integer' AND pos + t.value <= length(${foldedColumn}) + 1)
         OR (step = 0 AND t.type = 'text' AND substr(${foldedColumn}, pos, length(t.value)) = t.value)
    )
    SELECT 1 FROM positions WHERE token = ${tokens.length} AND pos = length(${foldedColumn}) + 1
  )`;
}
