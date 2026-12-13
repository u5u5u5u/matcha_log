import CircularProgress from "@/components/util/CircularProgress";
import { tasteAxes, TASTE_MAX, type TasteValues } from "@/lib/taste";
import styles from "./index.module.scss";

export default function TasteProfile({ posts }: { posts: TasteValues[] }) {
  if (posts.length === 0) return null;

  return (
    <div className={styles.statsRow} aria-label="味指数の平均">
      {tasteAxes.map(({ key, label }) => {
        const values = posts.flatMap(post => {
          const value = post[key];
          return value === null ? [] : [value];
        });
        if (values.length === 0) return <span key={key}>{label} 平均なし</span>;
        const average = values.reduce((total, value) => total + value, 0) / values.length;
        return (
          <CircularProgress key={key} value={Number(average.toFixed(1))}
            max={TASTE_MAX} size={80} strokeWidth={8} label={label} />
        );
      })}
    </div>
  );
}
