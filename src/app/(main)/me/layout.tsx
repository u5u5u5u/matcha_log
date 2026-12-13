import { getServerUser } from "@/lib/auth";
import { redirect } from "next/navigation";

export default async function MyPageLayout({ children }: { children: React.ReactNode }) {
  if (!await getServerUser()) redirect("/login");
  return children;
}
