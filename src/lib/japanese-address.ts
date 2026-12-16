import { prefectures } from "./places";

// Same order as the two-digit JIS prefecture codes.
const romanized = [
  "hokkaido", "aomori", "iwate", "miyagi", "akita", "yamagata", "fukushima",
  "ibaraki", "tochigi", "gunma", "saitama", "chiba", "tokyo", "kanagawa",
  "niigata", "toyama", "ishikawa", "fukui", "yamanashi", "nagano",
  "gifu", "shizuoka", "aichi", "mie", "shiga", "kyoto", "osaka", "hyogo",
  "nara", "wakayama", "tottori", "shimane", "okayama", "hiroshima", "yamaguchi",
  "tokushima", "kagawa", "ehime", "kochi", "fukuoka", "saga", "nagasaki",
  "kumamoto", "oita", "miyazaki", "kagoshima", "okinawa",
];

export function stateName(state?: string | null) {
  if (!state) return undefined;
  const key = state.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase()
    .replace(/(?: (?:prefecture|metropolis)|[- ](?:ken|fu|to))$/, "");
  return prefectures[romanized.indexOf(key)];
}

export function japaneseAddress(address: string | null): string | null {
  if (!address) return address;
  const parts = address.split(/[,，]\s*/).map(part => {
    const variants = part.split(/[|｜]/).map(value => value.trim());
    return variants.find(value => /[一-龯ぁ-んァ-ヶ]/u.test(value)) ?? part.trim();
  });
  if (parts.length === 1) return japaneseAddressPart(parts[0]);
  if (/^(?:日本|Japan)$/i.test(parts.at(-1)!)) parts.pop();
  const last = parts.at(-1) ?? "";
  const postal = last.match(/(?:^|\s)〒?(\d{3}-\d{4})$/)?.[1];
  const state = last.replace(/(?:^|\s)〒?\d{3}-\d{4}$/, "");
  const region = state || parts.at(-2);
  const pref = stateName(region) ?? prefectures.find(name => name === region);
  if (!pref) {
    // Nearby results can end in a neighbourhood or a separate postal code.
    const fields = [...parts.slice(0, -1), state].filter(Boolean).map(japaneseAddressPart);
    const city = fields.findLastIndex(value => /[市区町村]$/u.test(value));
    if (city <= 0) return parts.map(japaneseAddressPart).join(", ") || address;
    const ordered = [...fields.slice(city), ...fields.slice(0, city).reverse()];
    return [...ordered, postal && "〒" + postal].filter(Boolean).join(" ");
  }
  const body = parts.slice(0, state ? -1 : -2).reverse().join(" ");
  return [pref + body, postal && "〒" + postal].filter(Boolean).join(" ");
}

function japaneseAddressPart(part: string): string {
  return part.replace(/[a-zōū]+ (?:Prefecture|Metropolis)\b/gi, name => stateName(name) ?? name);
}
