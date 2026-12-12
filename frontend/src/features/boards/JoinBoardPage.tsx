import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { BrandMark } from "../../components/BrandMark";
import { ApiError, linksApi } from "../../lib/api";

export function JoinBoardPage() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError("Invalid share link.");
      return;
    }
    let active = true;
    linksApi
      .join(token)
      .then((board) => {
        if (active) navigate(`/boards/${board.id}`, { replace: true });
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : "Could not join this board.");
        }
      });
    return () => {
      active = false;
    };
  }, [token, navigate]);

  return (
    <div style={{ minHeight: "100%", display: "flex", flexDirection: "column" }}>
      <header className="topbar">
        <BrandMark to="/boards" />
      </header>
      <main className="dot-grid" style={{ flex: 1, padding: "40px 48px" }}>
        {error ? (
          <div style={{ maxWidth: 420 }}>
            <div className="form-error" role="alert">
              <span>{error}</span>
            </div>
            <Link to="/boards" className="btn btn-secondary" style={{ marginTop: 16 }}>
              Back to boards
            </Link>
          </div>
        ) : (
          <p style={{ margin: 0, color: "var(--muted)" }}>Joining board...</p>
        )}
      </main>
    </div>
  );
}