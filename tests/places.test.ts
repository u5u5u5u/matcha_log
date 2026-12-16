import { japaneseAddress } from "../src/lib/japanese-address";
import assert from "node:assert/strict";
import test from "node:test";
import { findGeoapifyPlaces, getGeoapifyPlace } from "../src/lib/data/geoapify";
import { formatDistance, rankPlaces, shopMapUrl, type PlaceOption } from "../src/lib/places";

const properties = {
  place_id: "iizuka-teahouse", name: "テスト茶房",
  country_code: "jp", address_line2: "福岡県飯塚市テスト町1", state_code: "JP-40",
  city: "飯塚市", lat: 33.64, lon: 130.68,
};

test("Geoapify search keeps Japanese venue IDs, addresses and coordinates", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async (input: URL) => {
    assert.equal(input.origin, "https://api.geoapify.com");
    assert.equal(input.pathname, "/v1/geocode/autocomplete");
    assert.equal(input.searchParams.get("text"), "茶房 飯塚");
    assert.equal(input.searchParams.get("filter"), "countrycode:jp");
    return Response.json({ features: [
      { properties },
      { properties: { ...properties, place_id: "invalid", lat: 91 } },
      { properties: { ...properties, place_id: "foreign", country_code: "us" } },
    ] });
  });
  assert.deepEqual(await findGeoapifyPlaces("test-key", "茶房 飯塚"), [{
    source: "geoapify", id: "iizuka-teahouse", geoapifyId: "iizuka-teahouse",
    name: "テスト茶房", address: "福岡県飯塚市テスト町1",
    prefecture: "福岡県", municipality: "飯塚市", lat: 33.64, lng: 130.68,
  }]);
  assert.equal(fetch.mock.callCount(), 1);
});

test("saving a venue selects the provider's canonical details and map query", async t => {
  t.mock.method(globalThis, "fetch", async (input: URL) => {
    assert.equal(input.pathname, "/v2/place-details");
    assert.equal(input.searchParams.get("id"), "selected-venue");
    return Response.json({ features: [
      { properties: { ...properties, place_id: "other-feature", feature_type: "building" } },
      { properties: { ...properties, feature_type: "details" } },
    ] });
  });
  const place = await getGeoapifyPlace("test-key", "selected-venue");
  assert.ok(place);
  assert.equal(place.id, "iizuka-teahouse");
  assert.equal(new URL(shopMapUrl(place)).searchParams.get("query"), "33.64,130.68");
  assert.equal(new URL(shopMapUrl({
    ...place, lat: null, lng: null, address: null,
  })).searchParams.get("query"), "福岡県 飯塚市 テスト茶房");
});

test("nearby results interleave saved and external venues, with missing coordinates last", () => {
  const saved: PlaceOption = {
    source: "saved", id: "a", name: "茶房", lat: 33.651, lng: 130.68,
    geoapifyId: null, address: null, prefecture: null, municipality: null,
  };
  const places: PlaceOption[] = [
    { ...saved, id: "unknown", lat: null }, saved,
    { ...saved, source: "geoapify", id: "b", lat: 33.641 },
  ];
  const ranked = rankPlaces(places, { lat: 33.64, lng: 130.68 });
  assert.deepEqual(ranked.map(row => row.place.id), ["b", "a", "unknown"]);
  assert.deepEqual(ranked.map(row => row.meters === null ? null : formatDistance(row.meters)), ["約110m", "約1.2km", null]);
  assert.deepEqual(rankPlaces(places).map(row => row.place), places);
});

test("nearby addresses and saved details use Japanese prefectures even without state codes", async t => {
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    assert.equal(url.searchParams.get("lang"), "ja");
    return Response.json({ features: [{ properties: {
      ...properties, state_code: null, state: "Kumamoto Prefecture", city: "熊本市",
      address_line2: "三年坂通り, 中央区, 熊本市, Kumamoto Prefecture 860-8601, 日本",
      feature_type: "details",
    } }] });
  });
  const [near] = await findGeoapifyPlaces("key", "", { lat: 32.8, lng: 130.7 });
  assert.equal(near.address, "熊本県熊本市 中央区 三年坂通り 〒860-8601");
  assert.equal(near.prefecture, "熊本県");
  assert.equal(near.municipality, "熊本市");
  assert.deepEqual(await getGeoapifyPlace("key", near.id), near);
});

test("Japanese address formatting keeps street names and postal codes", () => {
  assert.equal(japaneseAddress("福岡県飯塚市テスト町1"), "福岡県飯塚市テスト町1");
  assert.equal(japaneseAddress("大村市, Nagasaki Prefecture, 856-0834, Japan"), "長崎県大村市 〒856-0834");
  assert.equal(japaneseAddress("大分市, Ōita Prefecture, 日本"), "大分県大分市");
  assert.equal(japaneseAddress("Hamacho Arcade | 浜町アーケード, 浜町, 長崎市, Nagasaki Prefecture 850-8685, 日本"),
    "長崎県長崎市 浜町 浜町アーケード 〒850-8685");
  assert.equal(japaneseAddress("新宿区, Tokyo, 日本"), "東京都新宿区");
});

test("nearby addresses without prefectures preserve supplied locality data", () => {
  assert.equal(japaneseAddress("国道201号, 伊岐須, 飯塚市, 820-0017"), "飯塚市 伊岐須 国道201号 〒820-0017");
  assert.equal(japaneseAddress("国道201号, 横田, 飯塚市, 片島三丁目 820-0017"), "飯塚市 片島三丁目 横田 国道201号 〒820-0017");
});
