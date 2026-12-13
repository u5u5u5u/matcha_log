import React from "react";
import { Input } from "@/components/util/input";
import styles from "./ShopField.module.scss";

type Props = {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
};

export default function ShopField({ value, onChange }: Props) {
  return (
    <div className={styles.field}>
      <label htmlFor="shop">店舗名（任意）</label>
      <Input
        id="shop"
        name="shop"
        value={value}
        onChange={onChange}
      />
    </div>
  );
}
