import { useEffect } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";


import { AuthPage } from "./features/auth/AuthPage";
import { BoardsPage } from "./features/boards/BoardsPage";
import { BoardEditorPage } from "./features/editor/BoardEditorPage";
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
        </Route>

        <Route path="*" element={<Navigate to="/boards" replace />} />
      </Routes>
    </BrowserRouter>
  );
}