"use client";

import { useState } from "react";
import { prefectures, type ShopRegion } from "@/lib/places";
import styles from "./page.module.scss";

export default function RegionFilter({ prefecture, municipality, regions }: ShopRegion & { regions: ShopRegion[] }) {
  const [selected, setSelected] = useState(prefecture ?? "");
  const municipalities = new Set(regions.filter(region => region.prefecture === selected)
    .flatMap(region => region.municipality ? [region.municipality] : []));
  if (selected === prefecture && municipality) municipalities.add(municipality);

  return (
    <fieldset className={styles.regionFilter}>
      <legend>地域</legend>
      <label className={styles.field}>
        <span>都道府県</span>
        <select name="pref" value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">全国</option>
          {prefectures.map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
      {municipalities.size > 0 && <label className={styles.field}>
        <span>市区町村</span>
        <select name="city" key={selected} defaultValue={selected === prefecture ? municipality ?? "" : ""}>
          <option value="">すべての市区町村</option>
          {[...municipalities].map(value => <option key={value}>{value}</option>)}
        </select>
      </label>}
    </fieldset>
  );
}
