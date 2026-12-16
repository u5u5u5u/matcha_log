import { japaneseAddress, stateName } from "../japanese-address";
import { z } from "zod";
import { maxPlaceIdLength, prefectures, type Coordinates, type PlaceOption } from "@/lib/places";

const properties = z.object({
  place_id: z.string().min(2).max(maxPlaceIdLength),
  name: z.string().trim().min(1).max(maxPlaceIdLength),
  country_code: z.literal("jp"),
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
  formatted: z.string().trim().nullish(),
  address_line2: z.string().trim().nullish(),
  state: z.string().trim().nullish(),
  state_code: z.string().trim().nullish(),
  city: z.string().trim().nullish(),
  town: z.string().trim().nullish(),
  village: z.string().trim().nullish(),
  district: z.string().trim().nullish(),
  feature_type: z.string().optional(),
});

const collection = z.object({ features: z.array(z.object({ properties: z.unknown() })) });
const limit = 8;

function normalizePlace(place: z.infer<typeof properties>): PlaceOption {
  const address = japaneseAddress(place.address_line2 || place.formatted || null);
  const code = /^(?:JP-)?(\d{2})$/i.exec(place.state_code ?? "")?.[1];
  const prefecture = (code ? prefectures[Number(code) - 1] : undefined)
    ?? prefectures.find(name => place.state === name || place.state === name.slice(0, -1))
    ?? stateName(place.state)
    ?? prefectures.find(name => address?.includes(name))
    ?? null;
  const municipality = prefecture
    ? [place.city, place.town, place.village, place.district]
      .find(name => name && name !== prefecture && name.length <= 80 && /[市区町村]$/u.test(name)) ?? null
    : null;

  return {
    source: "geoapify", id: place.place_id, geoapifyId: place.place_id, name: place.name,
    address, prefecture, municipality, lat: place.lat, lng: place.lon,
  };
}

async function requestPlaces(apiKey: string, path: string, params: Record<string, string>) {
  const url = new URL(path, "https://api.geoapify.com");
  url.search = new URLSearchParams({ ...params, apiKey }).toString();
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(4500) });
  if (!response.ok) throw new Error("Geoapify lookup failed");
  return collection.parse(await response.json()).features.flatMap(feature => {
    const parsed = properties.safeParse(feature.properties);
    return parsed.success ? [parsed.data] : [];
  });
}

export async function findGeoapifyPlaces(apiKey: string, query: string, near?: Coordinates) {
  const bias: Record<string, string> = near ? { bias: `proximity:${near.lng},${near.lat}` } : {};
  const rows = query
    ? await requestPlaces(apiKey, "/v1/geocode/autocomplete", {
      text: query, filter: "countrycode:jp", type: "amenity", lang: "ja", limit: String(limit), ...bias,
    })
    : near ? await requestPlaces(apiKey, "/v2/places", {
      categories: "catering,commercial.food_and_drink", lang: "ja",
      filter: `circle:${near.lng},${near.lat},3500`, limit: String(limit), ...bias,
    }) : [];
  return rows.map(normalizePlace);
}

export async function getGeoapifyPlace(apiKey: string, id: string) {
  const places = await requestPlaces(apiKey, "/v2/place-details", { id, features: "details", lang: "ja" });
  const place = places.find(result => result.feature_type === "details");
  return place ? normalizePlace(place) : null;
}
