import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { apiRequest } from "@/lib/api";
import type { AuthUser } from "@/types/portal";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  isDevDemoMode: boolean;
  hasPermission: (key: string) => boolean;
  refreshUser: () => Promise<void>;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isDevDemoMode, setIsDevDemoMode] = useState(false);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: AuthUser | null; isDevDemoMode: boolean }>(
        "/api/auth/me"
      );
      setUser(data.user);
      setIsDevDemoMode(Boolean(import.meta.env.DEV && data.isDevDemoMode));
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await apiRequest<{ user: AuthUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    await apiRequest("/api/auth/logout", { method: "POST" });
    setUser(null);
  }, []);

  const hasPermission = useCallback(
    (key: string) => Boolean(user?.permissions.includes(key)),
    [user]
  );

  return (
    <AuthContext.Provider
      value={{ user, loading, isDevDemoMode, hasPermission, refreshUser, login, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
