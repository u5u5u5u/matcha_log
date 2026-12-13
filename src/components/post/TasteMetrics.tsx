import CircularProgress from "@/components/util/CircularProgress";
import { formatTaste, tasteAxes, TASTE_MAX, type TasteValues } from "@/lib/taste";

type Props = {
  post: TasteValues & { legacyTaste: TasteValues };
  className: string;
};

export default function TasteMetrics({ post, className }: Props) {
  return (
    <div className={className} aria-label="味指数">
      {tasteAxes.map(({ key, label }) => {
        const value = post[key];
        return value === null
          ? <span key={key}>{label} {formatTaste(value, post.legacyTaste[key])}</span>
          : <CircularProgress key={key} value={value} max={TASTE_MAX} label={label} size={70} />;
      })}
    </div>
  );
}
