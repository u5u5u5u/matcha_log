export const dynamic = "force-dynamic";

import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/lib/db";
import { posts as postTable, shops } from "@/lib/db/schema";
import { containsSearchTerm } from "@/lib/data/search";
import { readPostPage } from "@/lib/data/posts";
import { readPostedRegions } from "@/lib/data/places";
import { postRatings } from "@/lib/data/taste";
import { prefectures, regionLabel } from "@/lib/places";
import { TASTE_MAX } from "@/lib/taste";
import type { PostCursor } from "@/types/post";
import Link from "next/link";
import React from "react";
import SearchResults from "./SearchResults";
import RegionFilter from "./RegionFilter";
import styles from "./page.module.scss";

type Category = "SWEET" | "DRINK";
type TasteRange = { min?: number; max?: number };
type SearchFilters = {
  textQuery?: string;
  shopQuery?: string;
  prefecture?: string;
  municipality?: string;
  category?: Category;
  richnessRange: TasteRange;
  bitternessRange: TasteRange;
  sweetnessRange: TasteRange;
};

const searchPageSize = 20;

function searchWhere(db: AppDatabase, {
  textQuery, shopQuery, prefecture, municipality, category, richnessRange, bitternessRange, sweetnessRange,
}: SearchFilters) {
  const shopWhere = and(
    shopQuery ? containsSearchTerm(shops.nameSearch, shopQuery) : undefined,
    prefecture ? eq(shops.prefecture, prefecture) : undefined,
    municipality ? eq(shops.municipality, municipality) : undefined,
  );
  return and(
    textQuery ? containsSearchTerm(postTable.titleSearch, textQuery) : undefined,
    category ? eq(postTable.category, category) : undefined,
    richnessRange.min === undefined ? undefined : gte(postRatings.richness, richnessRange.min),
    richnessRange.max === undefined ? undefined : lte(postRatings.richness, richnessRange.max),
    bitternessRange.min === undefined ? undefined : gte(postRatings.bitterness, bitternessRange.min),
    bitternessRange.max === undefined ? undefined : lte(postRatings.bitterness, bitternessRange.max),
    sweetnessRange.min === undefined ? undefined : gte(postRatings.sweetness, sweetnessRange.min),
    sweetnessRange.max === undefined ? undefined : lte(postRatings.sweetness, sweetnessRange.max),
    shopWhere ? inArray(postTable.shopId, db.select({ id: shops.id }).from(shops).where(shopWhere)) : undefined,
  );
}

function normalizeTextParam(value?: string) {
  const normalized = typeof value === "string" ? value.trim() : undefined;
  return normalized ? normalized : undefined;
}

function normalizeScore(value?: string) {
  if (!value) return undefined;

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return undefined;

  return Math.max(1, Math.min(TASTE_MAX, Math.round(parsed)));
}

function normalizeRange(min?: string, max?: string) {
  const normalizedMin = normalizeScore(min);
  const normalizedMax = normalizeScore(max);

  if (normalizedMin === undefined && normalizedMax === undefined) {
    return { min: undefined, max: undefined };
  }

  if (
    normalizedMin !== undefined &&
    normalizedMax !== undefined &&
    normalizedMin > normalizedMax
  ) {
    return { min: normalizedMax, max: normalizedMin };
  }

  return { min: normalizedMin, max: normalizedMax };
}

function createRangeLabel(label: string, min?: number, max?: number) {
  if (min !== undefined && max !== undefined) {
    return `${label}: ${min}〜${max}`;
  }

  if (min !== undefined) {
    return `${label}: ${min}以上`;
  }

  if (max !== undefined) {
    return `${label}: ${max}以下`;
  }

  return undefined;
}

function TasteRangeField({
  label, prefix, min, max,
}: { label: string; prefix: string; min?: number; max?: number }) {
  return (
    <fieldset className={styles.rangeField}>
      <legend>{label}（1〜{TASTE_MAX}）</legend>
      <div className={styles.rangeInputs}>
        <label>
          下限
          <input name={prefix + "Min"} type="number" min={1} max={TASTE_MAX}
            defaultValue={min} aria-label={label + "の下限"} />
        </label>
        <label>
          上限
          <input name={prefix + "Max"} type="number" min={1} max={TASTE_MAX}
            defaultValue={max} aria-label={label + "の上限"} />
        </label>
      </div>
    </fieldset>
  );
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams?: Promise<{
    q?: string;
    cat?: Category;
    shop?: string;
    pref?: string;
    city?: string;
    min?: string;
    max?: string;
    rMin?: string;
    rMax?: string;
    bMin?: string;
    bMax?: string;
    sMin?: string;
    sMax?: string;
  }>;
}) {
  const { q, cat, shop, pref, city, min, max, rMin, rMax, bMin, bMax, sMin, sMax } =
    (await searchParams) || {};

  const textQuery = normalizeTextParam(q);
  const shopQuery = normalizeTextParam(shop);
  const prefecture = prefectures.find(value => value === pref);
  const municipality = prefecture ? normalizeTextParam(city)?.slice(0, 80) : undefined;
  const category = cat === "SWEET" || cat === "DRINK" ? cat : undefined;
  const richnessMinValue = rMin ?? min;
  const richnessMaxValue = rMax ?? max;
  const richnessRange = normalizeRange(richnessMinValue, richnessMaxValue);
  const bitternessRange = normalizeRange(bMin, bMax);
  const sweetnessRange = normalizeRange(sMin, sMax);

  const reversed = [
    ["濃さ", richnessMinValue, richnessMaxValue],
    ["苦さ", bMin, bMax],
    ["甘さ", sMin, sMax],
  ].filter(([, low, high]) => (normalizeScore(low) ?? 1) > (normalizeScore(high) ?? TASTE_MAX))
    .map(([label]) => label);

  const filters = { textQuery, shopQuery, prefecture, municipality, category, richnessRange, bitternessRange, sweetnessRange };
  const viewKey = `search:${JSON.stringify(filters)}`;
  const db = await getDb();
  const where = searchWhere(db, filters);
  const [firstPage, total, regions] = await Promise.all([
    readPostPage(db, { where, take: searchPageSize }),
    db.$count(postTable, where),
    readPostedRegions(db),
  ]);

  async function loadMoreAction(after: PostCursor) {
    "use server";
    try {
      const db = await getDb();
      return await readPostPage(db, { where: searchWhere(db, filters), take: searchPageSize, after });
    } catch {
      return { error: "検索結果の取得に失敗しました" };
    }
  }

  const detailFilterLabels = [
    shopQuery ? `店舗: ${shopQuery}` : undefined,
    createRangeLabel("濃さ", richnessRange.min, richnessRange.max),
    createRangeLabel("苦さ", bitternessRange.min, bitternessRange.max),
    createRangeLabel("甘さ", sweetnessRange.min, sweetnessRange.max),
  ].filter((label): label is string => Boolean(label));
  const activeFilterLabels = [
    ...(category ? [`カテゴリ: ${category === "SWEET" ? "スイーツ" : "ドリンク"}`] : []),
    ...(prefecture ? [regionLabel({ prefecture, municipality: municipality ?? null })] : []),
    ...detailFilterLabels,
  ];
  const hasDetailFilter = detailFilterLabels.length > 0;

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <div className={styles.searchPanel}>
          <form method="get" className={styles.searchForm}>
            <label htmlFor="post-keyword" className={styles.searchLabel}>品名で検索</label>
            <div className={styles.mainSearchRow}>
              <input
                id="post-keyword"
                name="q"
                type="search"
                placeholder="抹茶ラテ"
                defaultValue={q}
                className={styles.mainInput}
              />
              <button type="submit" className={styles.searchButton}>
                検索する
              </button>
            </div>

            {reversed.length > 0 && (
              <p role="status" className={styles.correction}>
                {reversed.join("・")}の下限と上限を入れ替えて検索しました。
              </p>
            )}
            <fieldset className={styles.categoryFilter}>
              <legend>カテゴリ</legend>
              <div className={styles.categoryOptions}>
                {[["", "すべて"], ["SWEET", "スイーツ"], ["DRINK", "ドリンク"]].map(([value, label]) => (
                  <label key={value}>
                    <input type="radio" name="cat" value={value} defaultChecked={(category ?? "") === value} />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
            <RegionFilter key={viewKey} prefecture={prefecture ?? null} municipality={municipality ?? null} regions={regions} />
            <details className={styles.detailAccordion} open={hasDetailFilter}>
              <summary className={styles.detailSummary}>
                店舗・味で絞り込む
                {hasDetailFilter && (
                  <span className={styles.summaryBadge}>
                    適用中 {detailFilterLabels.length}
                  </span>
                )}
              </summary>

              <div className={styles.detailBody}>
                <div className={styles.fieldGrid}>
                  <label className={styles.field}>
                    <span>店舗名</span>
                    <input
                      name="shop"
                      placeholder="店舗名で絞り込み"
                      defaultValue={shop}
                    />
                  </label>

                  <TasteRangeField label="濃さ" prefix="r" {...richnessRange} />
                  <TasteRangeField label="苦さ" prefix="b" {...bitternessRange} />
                  <TasteRangeField label="甘さ" prefix="s" {...sweetnessRange} />
                </div>

                <div className={styles.detailActions}>
                  <button type="submit" className={styles.searchButton}>
                    検索する
                  </button>
                  <Link href="/search" className={styles.resetLink}>
                    条件をクリア
                  </Link>
                </div>
              </div>
            </details>
          </form>
        </div>

        <SearchResults
          key={viewKey}
          viewKey={viewKey}
          firstPage={firstPage}
          total={total}
          activeFilterLabels={activeFilterLabels}
          loadMoreAction={loadMoreAction}
        />
      </div>
    </div>
  );
}
