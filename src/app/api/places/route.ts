import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { findGeoapifyPlaces } from "@/lib/data/geoapify";
import { findSavedPlaces } from "@/lib/data/places";
import { getDb } from "@/lib/db";
import { maxPlaceQueryLength, type PlaceSearchResult } from "@/lib/places";

const coordinates = z.tuple([z.coerce.number().min(-90).max(90), z.coerce.number().min(-180).max(180)]);

export async function GET(request: Request) {
  if (!await getCurrentUser()) return new Response(null, { status: 401 });
  const params = new URL(request.url).searchParams;
  const query = (params.get("q") ?? "").trim();
  if (query.length > maxPlaceQueryLength) return new Response(null, { status: 400 });
  const lat = params.get("lat");
  const lng = params.get("lng");
  const location = lat && lng ? coordinates.safeParse([lat, lng]) : undefined;
  const near = location?.success ? { lat: location.data[0], lng: location.data[1] } : undefined;
  if ((lat !== null || lng !== null) && !near) return new Response(null, { status: 400 });

  const db = await getDb();
  const { env } = await getCloudflareContext({ async: true });
  const searchExternal = Boolean(query || near);
  const [saved, external] = await Promise.all([
    findSavedPlaces(db, query, near),
    searchExternal && env.GEOAPIFY_API_KEY
      ? findGeoapifyPlaces(env.GEOAPIFY_API_KEY, query, near).catch(() => null)
      : Promise.resolve(null),
  ]);
  const savedGeoapify = new Set(saved.map(place => place.geoapifyId));
  const result: PlaceSearchResult = {
    places: [...saved, ...(external ?? []).filter(place => !savedGeoapify.has(place.geoapifyId))],
    externalUnavailable: searchExternal && external === null,
  };
  return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
}
