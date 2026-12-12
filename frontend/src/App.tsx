import { useEffect } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";

import { BrandMark } from "./components/BrandMark";
import { AuthPage } from "./features/auth/AuthPage";
import { authApi, hydrateAuth } from "./lib/api";
import { useAuthStore } from "./store/authStore";

function RequireAuth() {
  const user = useAuthStore((state) => state.user);
  const isReady = useAuthStore((state) => state.isReady);

  if (!isReady) {
    return (
      <div className="dot-grid" style={{ minHeight: "100%", padding: 48, color: "var(--muted)" }}>
        Loading session...
      </div>
    );
  }
  return user ? <Outlet /> : <Navigate to="/login" replace />;
}

function RedirectIfAuth() {
  const user = useAuthStore((state) => state.user);
  const isReady = useAuthStore((state) => state.isReady);

  if (!isReady) return null;
  return user ? <Navigate to="/boards" replace /> : <Outlet />;
}

function BoardsPlaceholder() {
  const user = useAuthStore((state) => state.user);

  return (
    <div style={{ minHeight: "100%", display: "flex", flexDirection: "column" }}>
      <header className="topbar">
        <BrandMark to="/boards" />
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ color: "var(--graphite)", fontSize: 13 }}>{user?.display_name}</span>
          <button type="button" className="btn btn-secondary" onClick={() => authApi.logout()}>
            Sign out
          </button>
        </div>
      </header>
      <main className="dot-grid" style={{ flex: 1, padding: "40px 48px" }}>
        <h1
          style={{
            margin: "0 0 8px",
            fontFamily: "var(--font-display)",
            fontWeight: 400,
            fontSize: 46,
            lineHeight: 1.05,
          }}
        >
          Your boards
        </h1>
        <p style={{ margin: 0, color: "var(--graphite)" }}>
          Signed in as {user?.email}. In Step 16 we build the full boards library here.
        </p>
      </main>
    </div>
  );
}

export function App() {
  useEffect(() => {
    void hydrateAuth();
  }, []);

  return (
    <BrowserRouter>
      <Routes>
        <Route element={<RedirectIfAuth />}>
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
        </Route>

        <Route element={<RequireAuth />}>
          <Route path="/boards" element={<BoardsPlaceholder />} />
        </Route>

        <Route path="*" element={<Navigate to="/boards" replace />} />
      </Routes>
    </BrowserRouter>
  );
}