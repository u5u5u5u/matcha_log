export const prefectures = [
  "北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県",
  "茨城県", "栃木県", "群馬県", "埼玉県", "千葉県", "東京都", "神奈川県",
  "新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県",
  "岐阜県", "静岡県", "愛知県", "三重県", "滋賀県", "京都府", "大阪府",
  "兵庫県", "奈良県", "和歌山県", "鳥取県", "島根県", "岡山県", "広島県", "山口県",
  "徳島県", "香川県", "愛媛県", "高知県", "福岡県", "佐賀県", "長崎県", "熊本県",
  "大分県", "宮崎県", "鹿児島県", "沖縄県",
] as const;

export const maxPlaceQueryLength = 160;
export const maxPlaceIdLength = 2048;

export type ShopRegion = { prefecture: string | null; municipality: string | null };

export type ShopPlace = ShopRegion & {
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  geoapifyId: string | null;
};

export type PlaceOption = ShopPlace & { id: string; source: "saved" | "geoapify" };
export type PostPlace = PlaceOption | (ShopRegion & { source: "manual"; name: string });

export type PlaceSearchResult = { places: PlaceOption[]; externalUnavailable: boolean };
export type Coordinates = { lat: number; lng: number };

export function regionLabel({ prefecture, municipality }: ShopRegion) {
  return [prefecture, municipality].filter(Boolean).join(" ");
}

export function shopMapUrl(shop: ShopPlace) {
  const query = shop.lat !== null && shop.lng !== null
    ? `${shop.lat},${shop.lng}`
    : [shop.address || regionLabel(shop), shop.name].filter(Boolean).join(" ");
  return "https://www.google.com/maps/search/?" + new URLSearchParams({ api: "1", query });
}

// Keep the precise browser location local. The API only needs rounded coordinates.
export function rankPlaces(places: PlaceOption[], near?: Coordinates) {
  const radians = Math.PI / 180;
  return places.map(place => {
    if (!near || place.lat === null || place.lng === null) return { place, meters: null };
    const a = Math.sin((place.lat - near.lat) * radians / 2) ** 2
      + Math.cos(near.lat * radians) * Math.cos(place.lat * radians)
      * Math.sin((place.lng - near.lng) * radians / 2) ** 2;
    return { place, meters: 12742000 * Math.asin(Math.sqrt(Math.min(1, a))) };
  }).sort((a, b) => (a.meters ?? Infinity) - (b.meters ?? Infinity));
}

export function formatDistance(meters: number) {
  if (meters < 10) return "10m未満";
  if (meters < 995) return `約${Math.round(meters / 10) * 10}m`;
  return `約${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)}km`;
}
