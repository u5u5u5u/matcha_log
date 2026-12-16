import React from "react";
import { Input } from "@/components/util/input";
import styles from "./TitleField.module.scss";
import { Asterisk } from "lucide-react";

type Props = {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
};

export default function TitleField({ value, onChange }: Props) {
  const [invalid, setInvalid] = React.useState(false);
  const error = invalid && !value.trim() ? "品名を入力してください。" : null;
  return (
    <div className={styles.field}>
      <label htmlFor="title">
        品名
        <Asterisk size={12} color={"#dc3545"} />
      </label>
      <Input
        id="title"
        name="title"
        value={value}
        onChange={event => {
          if (event.target.value.trim()) setInvalid(false);
          onChange(event);
        }}
        pattern=".*\S.*"
        aria-invalid={!!error}
        aria-describedby={error ? "title-error" : undefined}
        onInvalid={event => {
          event.preventDefault();
          const input = event.currentTarget;
          setInvalid(true);
          input.focus({ preventScroll: true });
          requestAnimationFrame(() => input.parentElement?.scrollIntoView({ block: "center" }));
        }}
        required
        className={error ? styles.error : undefined}
      />
      {error && <span id="title-error" role="alert" className={styles.errorText}>{error}</span>}
    </div>
  );
}
