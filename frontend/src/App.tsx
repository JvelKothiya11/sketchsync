import { useEffect } from "react";
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useParams } from "react-router-dom";

import { BrandMark } from "./components/BrandMark";
import { AuthPage } from "./features/auth/AuthPage";
import { BoardsPage } from "./features/boards/BoardsPage";
import { hydrateAuth } from "./lib/api";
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

function BoardEditorPlaceholder() {
  const { boardId } = useParams();
  return (
    <div style={{ minHeight: "100%", display: "flex", flexDirection: "column" }}>
      <header className="topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <BrandMark to="/boards" />
          <span style={{ color: "var(--line)", fontSize: 18 }}>|</span>
          <Link to="/boards" style={{ color: "var(--muted)", textDecoration: "none" }}>
            Boards
          </Link>
        </div>
      </header>
      <main className="dot-grid" style={{ flex: 1, padding: "40px 48px" }}>
        <p style={{ margin: 0, color: "var(--graphite)" }}>
          Editor for board {boardId}. In Step 17 we build the Konva canvas and tools here.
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
          <Route path="/boards" element={<BoardsPage />} />
          <Route path="/boards/:boardId" element={<BoardEditorPlaceholder />} />
        </Route>

        <Route path="*" element={<Navigate to="/boards" replace />} />
      </Routes>
    </BrowserRouter>
  );
}