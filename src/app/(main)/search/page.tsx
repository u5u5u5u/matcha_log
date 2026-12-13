export const dynamic = "force-dynamic";

import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { posts as postTable, shops } from "@/lib/db/schema";
import { containsSearchTerm } from "@/lib/data/search";
import { readPosts } from "@/lib/data/posts";
import { postRatings } from "@/lib/data/taste";
import { isHeicUrl } from "@/lib/storageUrl";
import { formatTaste, tasteAxes, TASTE_MAX } from "@/lib/taste";
import HeicImage from "@/components/util/HeicImage";
import Image from "next/image";
import Link from "next/link";
import React from "react";
import styles from "./page.module.scss";

type Category = "SWEET" | "DRINK";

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
  const { q, cat, shop, min, max, rMin, rMax, bMin, bMax, sMin, sMax } =
    (await searchParams) || {};

  const textQuery = normalizeTextParam(q);
  const shopQuery = normalizeTextParam(shop);
  const category = cat === "SWEET" || cat === "DRINK" ? cat : undefined;
  const richnessMinValue = rMin ?? min;
  const richnessMaxValue = rMax ?? max;
  const richnessRange = normalizeRange(richnessMinValue, richnessMaxValue);
  const bitternessRange = normalizeRange(bMin, bMax);
  const sweetnessRange = normalizeRange(sMin, sMax);

  const db = await getDb();
  const where = and(
    textQuery ? containsSearchTerm(postTable.titleSearch, textQuery) : undefined,
    category ? eq(postTable.category, category) : undefined,
    richnessRange.min === undefined ? undefined : gte(postRatings.richness, richnessRange.min),
    richnessRange.max === undefined ? undefined : lte(postRatings.richness, richnessRange.max),
    bitternessRange.min === undefined ? undefined : gte(postRatings.bitterness, bitternessRange.min),
    bitternessRange.max === undefined ? undefined : lte(postRatings.bitterness, bitternessRange.max),
    sweetnessRange.min === undefined ? undefined : gte(postRatings.sweetness, sweetnessRange.min),
    sweetnessRange.max === undefined ? undefined : lte(postRatings.sweetness, sweetnessRange.max),
    shopQuery ? inArray(postTable.shopId, db.select({ id: shops.id }).from(shops)
      .where(containsSearchTerm(shops.nameSearch, shopQuery)).limit(100)) : undefined,
  );
  const posts = await readPosts(db, { where, take: 20 });
  const detailFilterLabels = [
    shopQuery ? `店舗: ${shopQuery}` : undefined,
    createRangeLabel("濃さ", richnessRange.min, richnessRange.max),
    createRangeLabel("苦さ", bitternessRange.min, bitternessRange.max),
    createRangeLabel("甘さ", sweetnessRange.min, sweetnessRange.max),
  ].filter((label): label is string => Boolean(label));
  const activeFilterLabels = category
    ? [`カテゴリ: ${category === "SWEET" ? "スイーツ" : "ドリンク"}`, ...detailFilterLabels]
    : detailFilterLabels;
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

        <div className={styles.resultHeader}>
          <p className={styles.resultCount}>検索結果 {posts.length} 件</p>

          {activeFilterLabels.length > 0 && (
            <ul className={styles.filterList}>
              {activeFilterLabels.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          )}
        </div>

        <div className={styles.results}>
          {posts.length === 0 ? (
            <div className={styles.emptyState}>該当する投稿がありません。</div>
          ) : (
            posts.map((post) => {
              const photo = post.images[0];
              const summaryId = `result-${post.id}`;
              return (
                <Link
                  key={post.id}
                  href={`/post/${post.id}`}
                  className={styles.postCard}
                  aria-label={post.title}
                  aria-describedby={summaryId}
                >
                  <div className={styles.postPhoto}>
                    {photo && isHeicUrl(photo.url) ? (
                      <HeicImage src={photo.url} alt="" width={320} height={320} className={styles.postImage} />
                    ) : photo ? (
                      <Image
                        src={photo.url}
                        alt=""
                        width={320}
                        height={320}
                        className={styles.postImage}
                      />
                    ) : (
                      <div className={styles.noImage}>写真なし</div>
                    )}
                  </div>
                  <div className={styles.postInformation}>
                    <h2>{post.title}</h2>
                    <div id={summaryId}>
                      <p className={styles.postShop}>{post.shop?.name ?? "店舗情報なし"}</p>
                      <ul className={styles.postTaste}>
                        {tasteAxes.map(({ key, label }) => (
                          <li key={key}>{label} {formatTaste(post[key], post.legacyTaste[key])}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </Link>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
