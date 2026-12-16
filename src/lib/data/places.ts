import { japaneseAddress } from "../japanese-address";
import { and, asc, between, eq, isNotNull, or, sql } from "drizzle-orm";
import type { AppDatabase } from "@/lib/db";
import { posts, shops } from "@/lib/db/schema";
import type { Coordinates, PlaceOption } from "@/lib/places";

export async function findSavedPlaces(db: AppDatabase, query: string, near?: Coordinates): Promise<PlaceOption[]> {
  const terms = query.toLowerCase().split(/\s+/u).filter(Boolean);
  const nearby = near && !query
    ? and(between(shops.lat, near.lat - 0.035, near.lat + 0.035),
      between(shops.lng, near.lng - 0.045, near.lng + 0.045))
    : undefined;
  const latDelta = near && sql`(${shops.lat} - ${near.lat})`;
  const lngDelta = near && sql`(${shops.lng} - ${near.lng})`;
  const distance = near && latDelta && lngDelta && sql`${latDelta} * ${latDelta} + ${lngDelta} * ${lngDelta} * ${Math.cos(near.lat * Math.PI / 180) ** 2}`;
  const rows = await db.select({
    id: shops.id, name: shops.name, address: shops.address, lat: shops.lat, lng: shops.lng,
    prefecture: shops.prefecture, municipality: shops.municipality, geoapifyId: shops.geoapifyId,
  }).from(shops).where(and(nearby, ...terms.map(term => or(
    sql`instr(${shops.nameSearch}, ${term}) > 0`,
    sql`instr(lower(${shops.address}), ${term}) > 0`,
    sql`instr(${shops.prefecture} || coalesce(${shops.municipality}, ''), ${term}) > 0`,
  )))).orderBy(...(distance ? [sql`${distance} asc nulls last`] : []), asc(shops.nameSearch), asc(shops.id)).limit(8);
  return rows.map(row => ({ ...row, address: row.geoapifyId ? japaneseAddress(row.address) : row.address, source: "saved" }));
}

export function readPostedRegions(db: AppDatabase) {
  return db.selectDistinct({ prefecture: shops.prefecture, municipality: shops.municipality })
    .from(shops).innerJoin(posts, eq(posts.shopId, shops.id))
    .where(isNotNull(shops.prefecture)).orderBy(shops.prefecture, shops.municipality);
}
