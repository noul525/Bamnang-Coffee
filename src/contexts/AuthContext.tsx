import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";

export type AuthStatus =
  | "loading"
  | "unauthenticated"
  | "unauthorized"
  | "authenticated"
  | "error";

interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  shopName: string;
  errorMessage: string | null;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  retryAdminCheck: () => Promise<void>;
  setShopName: (name: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [shopName, setShopName] = useState<string>("Bamnang Coffee");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const verifyAdminSession = useCallback(async (session: Session | null) => {
    if (!supabase) {
      setUser(null);
      setStatus("unauthenticated");
      return;
    }

    if (!session?.user) {
      setUser(null);
      setErrorMessage(null);
      setStatus("unauthenticated");
      return;
    }

    setUser(session.user);
    setErrorMessage(null);
    setStatus("loading");

    try {
      const { data: adminRow, error: adminErr } = await supabase
        .from("admins")
        .select("user_id")
        .eq("user_id", session.user.id)
        .maybeSingle();

      if (adminErr) {
        setErrorMessage(
          "Could not verify your dashboard permissions right now. Check your network connection and retry.",
        );
        setStatus("error");
        return;
      }

      if (!adminRow) {
        setStatus("unauthorized");
        return;
      }

      const { data: settingsRow } = await supabase
        .from("shop_settings")
        .select("shop_name")
        .eq("id", 1)
        .maybeSingle();

      if (settingsRow?.shop_name) {
        setShopName(settingsRow.shop_name);
      }

      setStatus("authenticated");
    } catch {
      setErrorMessage(
        "A network error occurred while checking dashboard access. Please try again.",
      );
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    if (!supabase) {
      setStatus("unauthenticated");
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!mounted) return;
        if (error) {
          setErrorMessage("Could not restore your session. Please retry.");
          setStatus("error");
          return;
        }
        void verifyAdminSession(data.session);
      })
      .catch(() => {
        if (!mounted) return;
        setErrorMessage("Network error restoring your session. Please retry.");
        setStatus("error");
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      void verifyAdminSession(session);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [verifyAdminSession]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) {
      return { error: "Supabase is not configured." };
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error) {
      return { error: error.message };
    }

    await verifyAdminSession(data.session);
    return { error: null };
  }, [verifyAdminSession]);

  const signOut = useCallback(async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setUser(null);
    setErrorMessage(null);
    setStatus("unauthenticated");
  }, []);

  const retryAdminCheck = useCallback(async () => {
    if (!supabase) return;
    setStatus("loading");
    setErrorMessage(null);
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) {
        setErrorMessage("Could not verify your session. Please try again.");
        setStatus("error");
        return;
      }
      await verifyAdminSession(data.session);
    } catch {
      setErrorMessage("Network error while checking access. Please try again.");
      setStatus("error");
    }
  }, [verifyAdminSession]);

  return (
    <AuthContext.Provider
      value={{
        status,
        user,
        shopName,
        errorMessage,
        signIn,
        signOut,
        retryAdminCheck,
        setShopName,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
