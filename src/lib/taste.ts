export const TASTE_MAX = 5;

export const tasteAxes = [
  { key: "richness", label: "濃さ" },
  { key: "bitterness", label: "苦さ" },
  { key: "sweetness", label: "甘さ" },
] as const;

export type TasteAxis = typeof tasteAxes[number]["key"];
export type TasteValues = Record<TasteAxis, number | null>;

export function formatTaste(value: number | null, legacy?: number | null) {
  if (value !== null) return `${value} / ${TASTE_MAX}`;
  return legacy == null ? "未評価" : `旧記録 ${legacy}`;
}
