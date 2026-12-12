import { FormEvent, useEffect, useState } from "react";

import { RolePill } from "../../components/RolePill";
import { ApiError, linksApi } from "../../lib/api";
import type { BoardLink } from "../../types/api";

interface ShareDialogProps {
  boardId: string;
  onClose: () => void;
}

export function ShareDialog({ boardId, onClose }: ShareDialogProps) {
  const [links, setLinks] = useState<BoardLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<"viewer" | "editor">("viewer");
  const [expiryHours, setExpiryHours] = useState<string>("none");
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    linksApi
      .list(boardId)
      .then((data) => {
        if (active) setLinks(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : "Could not load share links.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [boardId]);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const expires_in_hours = expiryHours === "none" ? null : Number(expiryHours);
      const created = await linksApi.create(boardId, { role, expires_in_hours });
      setLinks((prev) => [created, ...prev]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create link.");
    } finally {
      setCreating(false);
    }
  }

  async function handleCopy(link: BoardLink) {
    const shareUrl = `${window.location.origin}/join/${link.token}`;
    await navigator.clipboard.writeText(shareUrl);
    setCopiedId(link.id);
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === link.id ? null : cur));
    }, 2000);
  }

  async function handleRevoke(linkId: string) {
    setError(null);
    try {
      await linksApi.revoke(boardId, linkId);
      setLinks((prev) => prev.filter((item) => item.id !== linkId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not revoke link.");
    }
  }

  return (
    <div
      className="dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-dialog-title"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        background: "rgba(30, 27, 24, 0.28)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 480,
          background: "var(--surface)",
          border: "1px solid var(--line)",
          borderRadius: "var(--radius-card)",
          padding: 24,
          boxShadow: "var(--shadow-float)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2
            id="share-dialog-title"
            style={{
              margin: 0,
              fontFamily: "var(--font-display)",
              fontSize: 30,
              fontWeight: 400,
            }}
          >
            Share board
          </h2>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>

        <p style={{ margin: "6px 0 18px", color: "var(--graphite)", fontSize: 13 }}>
          Anyone with the link joins with the role you choose below.
        </p>

        <form onSubmit={handleCreate} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <div className="field" style={{ flex: 1, minWidth: 120 }}>
            <label className="field-label" htmlFor="share-role">
              Role
            </label>
            <select
              id="share-role"
              className="input"
              value={role}
              onChange={(e) => setRole(e.target.value as "viewer" | "editor")}
            >
              <option value="viewer">Viewer</option>
              <option value="editor">Editor</option>
            </select>
          </div>

          <div className="field" style={{ flex: 1, minWidth: 130 }}>
            <label className="field-label" htmlFor="share-expiry">
              Expires
            </label>
            <select
              id="share-expiry"
              className="input"
              value={expiryHours}
              onChange={(e) => setExpiryHours(e.target.value)}
            >
              <option value="none">Never</option>
              <option value="24">24 hours</option>
              <option value="168">7 days</option>
            </select>
          </div>

          <div style={{ display: "flex", alignItems: "flex-end" }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={creating}
              style={{ height: 40 }}
            >
              {creating ? "Creating..." : "Create link"}
            </button>
          </div>
        </form>

        {error && (
          <div className="form-error" role="alert" style={{ marginTop: 14 }}>
            <span>{error}</span>
          </div>
        )}

        <div style={{ marginTop: 20, borderTop: "1px solid var(--line-soft)", paddingTop: 14 }}>
          <p
            style={{
              margin: "0 0 10px",
              fontFamily: "var(--font-mono)",
              fontSize: 11,
              textTransform: "uppercase",
              letterSpacing: "0.08em",
              color: "var(--muted)",
            }}
          >
            Active links
          </p>

          {loading ? (
            <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>Loading links...</p>
          ) : links.length === 0 ? (
            <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>
              No share links yet.
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 210, overflowY: "auto" }}>
              {links.map((link) => (
                <div
                  key={link.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "8px 10px",
                    background: "var(--paper)",
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius-btn)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                    <RolePill role={link.role} />
                    <span
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: 11,
                        color: "var(--muted)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {link.expires_at
                        ? `Expires ${new Date(link.expires_at).toLocaleDateString()}`
                        : "No expiry"}
                    </span>
                  </div>

                  <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 30, padding: "0 10px", fontSize: 12 }}
                      onClick={() => void handleCopy(link)}
                    >
                      {copiedId === link.id ? "Copied" : "Copy link"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 30, padding: "0 10px", fontSize: 12, color: "var(--signal)" }}
                      onClick={() => void handleRevoke(link.id)}
                    >
                      Revoke
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}