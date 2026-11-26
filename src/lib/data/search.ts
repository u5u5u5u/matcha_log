import { sql, type Column } from "drizzle-orm";

// SQLite LIKE folds ASCII only. Application writes and import also retain a
// Unicode-lowercased copy; the displayed title or shop name stays byte-for-byte intact.
export function containsSearchTerm(foldedColumn: Column, term: string) {
  return sql`${foldedColumn} LIKE ${"%" + term.toLowerCase() + "%"} ESCAPE char(92)`;
}
