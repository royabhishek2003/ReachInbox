import React, { createContext, useContext, useEffect, useState } from "react";
import { authApi, type UserProfile } from "../lib/api";

interface AuthContextType {
  user: UserProfile | null;
  loading: boolean;
  error: string | null;
  loginWithGoogle: () => void;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const refreshUser = async () => {
    try {
      const data = await authApi.getMe();
      setUser(data.user);
      setError(null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);

    // Check for session token in URL query (from OAuth redirect)
    const token = urlParams.get("token");
    if (token) {
      localStorage.setItem("mailq_token", token);
      window.history.replaceState({}, document.title, window.location.pathname);
    }

    // Check for error in URL query (e.g. from OAuth redirect failure)
    const oauthError = urlParams.get("error");
    if (oauthError) {
      setError(decodeURIComponent(oauthError));
      // Clean up URL without reload
      window.history.replaceState({}, document.title, window.location.pathname);
    }

    refreshUser();
  }, []);

  const loginWithGoogle = () => {
    window.location.href = authApi.getGoogleLoginUrl();
  };

  const logout = async () => {
    try {
      await authApi.logout();
    } finally {
      localStorage.removeItem("mailq_token");
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        error,
        loginWithGoogle,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
