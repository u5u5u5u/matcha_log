import { formatTaste, tasteAxes, TASTE_MAX, type TasteAxis, type TasteValues } from "@/lib/taste";
import { Leaf } from "lucide-react";
import styles from "./RatingSliders.module.scss";

type Props = TasteValues & {
  legacyTaste?: TasteValues;
  onChange: (name: TasteAxis, value: number | null) => void;
};

export default function RatingSliders({ legacyTaste, onChange, ...taste }: Props) {
  return (
    <section aria-label="味指数" className={styles.sliderSection}>
      <p className={styles.scaleHint}>味指数は任意（1 弱い・5 強い）</p>
      {tasteAxes.map(({ key, label }) => {
        const value = taste[key];
        return (
          <div className={styles.sliderField} key={key}>
            <div className={styles.fieldLabel}>{label} {formatTaste(value, legacyTaste?.[key])}</div>
            <div className={styles.ratingContainer} role="group" aria-label={label}>
              {Array.from({ length: TASTE_MAX }, (_, index) => {
                const level = index + 1;
                const active = value !== null && level <= value;
                return (
                  <button
                    key={level}
                    type="button"
                    className={styles.ratingButton}
                    onClick={() => onChange(key, level)}
                    aria-label={label + " " + level + " / " + TASTE_MAX}
                    aria-pressed={level === value}
                  >
                    <Leaf aria-hidden="true" className={active ? styles.active : styles.inactive}
                      fill={active ? "currentColor" : "none"} size={28} />
                  </button>
                );
              })}
            </div>
            {(value !== null || legacyTaste?.[key] != null) && (
              <button type="button" className={styles.clearRating} onClick={() => onChange(key, null)}>
                {label}を未評価にする
              </button>
            )}
          </div>
        );
      })}
    </section>
  );
}
