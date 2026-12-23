import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { supabase } from "../supabase";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [profile, setProfile] = useState(null);
  const [profileFor, setProfileFor] = useState(null); // user id whose profile has been checked
  const [authMessage, setAuthMessage] = useState("");

  const userId = session?.user?.id ?? null;

  // 1) Track the Supabase login session
  useEffect(() => {
    let active = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(data.session);
        setSessionReady(true);
      })
      .catch(() => {
        if (active) setSessionReady(true);
      });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, newSession) => {
        setSession(newSession);
        setSessionReady(true);
      },
    );

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // 2) When a user is logged in, load and verify their profile
  useEffect(() => {
    if (!sessionReady) return;

    if (!userId) {
      setProfile(null);
      setProfileFor(null);
      return;
    }

    if (profileFor === userId) return;

    let cancelled = false;

    async function loadProfile() {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, full_name, role, is_active")
        .eq("id", userId)
        .maybeSingle();

      if (cancelled) return;

      let problem = "";
      if (error) {
        console.error("Profile load error:", error);
        problem =
          "We could not load your account details. Please check your connection and try again.";
      } else if (!data) {
        problem =
          "Your account has not been set up yet. Please contact the shop owner.";
      } else if (!data.is_active) {
        problem =
          "This account has been deactivated. Please contact the shop owner.";
      }

      if (problem) {
        setProfile(null);
        setAuthMessage(problem);
        await supabase.auth.signOut({ scope: "local" });
        return;
      }

      setProfile(data);
      setProfileFor(userId);
      setAuthMessage("");
    }

    loadProfile();

    return () => {
      cancelled = true;
    };
  }, [sessionReady, userId, profileFor]);

  const signOut = useCallback(async () => {
    setAuthMessage("");
    await supabase.auth.signOut({ scope: "local" });
  }, []);

  const clearAuthMessage = useCallback(() => setAuthMessage(""), []);

  const loading = !sessionReady || (userId !== null && profileFor !== userId);

  const value = useMemo(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      role: profile?.role ?? null,
      isOwner: profile?.role === "owner",
      initializing: !sessionReady,
      loading,
      authMessage,
      clearAuthMessage,
      signOut,
    }),
    [
      session,
      profile,
      sessionReady,
      loading,
      authMessage,
      clearAuthMessage,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return context;
}
