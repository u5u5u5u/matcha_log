"use client";
import { createContext, useContext, type ReactNode } from "react";
import { authClient } from "@/lib/auth/client";

type SessionUser = typeof authClient.$Infer.Session.user;
const AuthContext = createContext<{ user: SessionUser | null; loading: boolean }>({
  user: null, loading: true,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, isPending } = authClient.useSession();
  return (
    <AuthContext.Provider value={{ user: data?.user ?? null, loading: isPending }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
