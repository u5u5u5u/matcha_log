import assert from "node:assert/strict";
import test from "node:test";
import { findGeoapifyPlaces, getGeoapifyPlace } from "../src/lib/data/geoapify";
import { shopMapUrl } from "../src/lib/places";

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
