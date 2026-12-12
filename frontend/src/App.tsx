import { useEffect } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";

import { AuthPage } from "./features/auth/AuthPage";
import { BoardsPage } from "./features/boards/BoardsPage";
import { JoinBoardPage } from "./features/boards/JoinBoardPage";
import { BoardEditorPage } from "./features/editor/BoardEditorPage";
import { hydrateAuth } from "./lib/api";
import { useAuthStore } from "./store/authStore";

function getSafeReturnPath(state: unknown): string {
  const raw = (state as { from?: unknown } | null)?.from;
  if (typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//")) {
    return raw;
  }
  return "/boards";
}

function RequireAuth() {
  const user = useAuthStore((state) => state.user);
  const isReady = useAuthStore((state) => state.isReady);
  const location = useLocation();

  if (!isReady) {
    return (
      <div className="dot-grid" style={{ minHeight: "100%", padding: 48, color: "var(--muted)" }}>
        Loading session...
      </div>
    );
  }
  return user ? (
    <Outlet />
  ) : (
    <Navigate to="/login" state={{ from: `${location.pathname}${location.search}` }} replace />
  );
}

function RedirectIfAuth() {
  const user = useAuthStore((state) => state.user);
  const isReady = useAuthStore((state) => state.isReady);
  const location = useLocation();

  if (!isReady) return null;
  return user ? <Navigate to={getSafeReturnPath(location.state)} replace /> : <Outlet />;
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
          <Route path="/boards/:boardId" element={<BoardEditorPage />} />
          <Route path="/join/:token" element={<JoinBoardPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/boards" replace />} />
      </Routes>
    </BrowserRouter>
  );
}