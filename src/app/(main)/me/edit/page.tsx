export const dynamic = "force-dynamic";

import ProfileEditForm from "@/components/me/ProfileEditForm";
import { getServerUser } from "@/lib/auth";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import styles from "./page.module.scss";

export default async function ProfileEditPage() {
  const currentUser = await getServerUser();
  if (!currentUser) {
    return <div>ログインしてください</div>;
  }
  const db = await getDb();
  const [user] = await db.select({ name: users.name, email: users.email, iconUrl: users.iconUrl })
    .from(users).where(eq(users.id, currentUser.id));
  if (!user) {
    return <div>ユーザーが見つかりません</div>;
  }
  return (
    <div className={styles.container}>
      <ProfileEditForm
        initialName={user.name || ""}
        initialEmail={user.email}
        initialIconUrl={user.iconUrl || ""}
      />
    </div>
  );
}
