import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { BoardSketchPreview } from "../../components/BoardSketchPreview";
import { BrandMark } from "../../components/BrandMark";
import { RolePill } from "../../components/RolePill";
import { ApiError, authApi, boardsApi } from "../../lib/api";
import { formatRelativeTime, getInitials } from "../../lib/format";
import { useAuthStore } from "../../store/authStore";
import type { Board } from "../../types/api";
import "./BoardsPage.css";

type SidebarTab = "all" | "shared" | "archived";
type FilterChip = "recent" | "owned" | "shared";

export function BoardsPage() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);

  const [boards, setBoards] = useState<Board[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("all");
  const [filterChip, setFilterChip] = useState<FilterChip>("recent");
  const [search, setSearch] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [menuBoardId, setMenuBoardId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [renameTarget, setRenameTarget] = useState<Board | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Board | null>(null);

  useEffect(() => {
    let active = true;
    boardsApi
      .list(true)
      .then((data) => {
        if (active) setBoards(data);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : "Could not load boards.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const counts = useMemo(() => {
    const activeBoards = boards.filter((b) => !b.is_archived);
    return {
      all: activeBoards.length,
      shared: activeBoards.filter((b) => b.role !== "owner").length,
      archived: boards.filter((b) => b.is_archived).length,
    };
  }, [boards]);

  const visibleBoards = useMemo(() => {
    const query = search.trim().toLowerCase();
    return boards.filter((board) => {
      if (sidebarTab === "archived" ? !board.is_archived : board.is_archived) return false;
      if (sidebarTab === "shared" && board.role === "owner") return false;
      if (sidebarTab === "all") {
        if (filterChip === "owned" && board.role !== "owner") return false;
        if (filterChip === "shared" && board.role === "owner") return false;
      }
      if (query && !board.title.toLowerCase().includes(query)) return false;
      return true;
    });
  }, [boards, sidebarTab, filterChip, search]);

  async function handleCreateBoard(event: FormEvent) {
    event.preventDefault();
    const cleaned = newTitle.trim();
    if (!cleaned) {
      setCreateError("Board title cannot be blank.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const created = await boardsApi.create(cleaned);
      setBoards((prev) => [created, ...prev]);
      setCreateOpen(false);
      setNewTitle("");
      navigate(`/boards/${created.id}`);
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : "Could not create board.");
    } finally {
      setCreating(false);
    }
  }

  async function handleRenameSubmit(event: FormEvent) {
    event.preventDefault();
    if (!renameTarget) return;
    const cleaned = renameTitle.trim();
    if (!cleaned) return;
    try {
      const updated = await boardsApi.update(renameTarget.id, { title: cleaned });
      setBoards((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      setRenameTarget(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not rename board.");
    }
  }

  async function handleToggleArchive(board: Board) {
    setMenuBoardId(null);
    try {
      const updated = await boardsApi.update(board.id, { is_archived: !board.is_archived });
      setBoards((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update board.");
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    try {
      await boardsApi.remove(deleteTarget.id);
      setBoards((prev) => prev.filter((b) => b.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete board.");
    }
  }

  return (
    <div className="boards-shell">
      <header className="topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button
            type="button"
            className="icon-btn mobile-menu-btn"
            aria-label="Toggle boards navigation"
            onClick={() => setSidebarOpen((open) => !open)}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path
                d="M3 5H17M3 10H17M3 15H17"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
          <BrandMark to="/boards" />
        </div>

        <input
          type="search"
          aria-label="Search boards"
          className="input boards-topbar-search"
          placeholder="Search boards..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <div className="boards-topbar-right">
          <button type="button" className="btn btn-secondary" onClick={() => authApi.logout()}>
            Sign out
          </button>
          <div className="avatar-circle" title={user?.display_name ?? ""}>
            {getInitials(user?.display_name ?? "")}
          </div>
        </div>
      </header>

      <div className="boards-body">
        <aside className={`boards-sidebar ${sidebarOpen ? "boards-sidebar--open" : ""}`}>
          <nav className="boards-nav" aria-label="Board library">
            <button
              type="button"
              className={`boards-nav-item ${sidebarTab === "all" ? "boards-nav-item--active" : ""}`}
              onClick={() => {
                setSidebarTab("all");
                setSidebarOpen(false);
              }}
            >
              <span>All boards</span>
              <span className="boards-nav-count">{counts.all}</span>
            </button>
            <button
              type="button"
              className={`boards-nav-item ${sidebarTab === "shared" ? "boards-nav-item--active" : ""}`}
              onClick={() => {
                setSidebarTab("shared");
                setSidebarOpen(false);
              }}
            >
              <span>Shared with me</span>
              <span className="boards-nav-count">{counts.shared}</span>
            </button>
            <button
              type="button"
              className={`boards-nav-item ${sidebarTab === "archived" ? "boards-nav-item--active" : ""}`}
              onClick={() => {
                setSidebarTab("archived");
                setSidebarOpen(false);
              }}
            >
              <span>Archived</span>
              <span className="boards-nav-count">{counts.archived}</span>
            </button>
          </nav>

          <p className="boards-sidebar-note">
            Boards sync live. Anyone with the link joins as a viewer.
          </p>
        </aside>

        <main className="boards-main">
          <div className="boards-header">
            <div>
              <h1 className="boards-title">Your boards</h1>
              <p className="boards-subtitle">Pick up where you left off.</p>
            </div>

            {!createOpen && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setCreateError(null);
                  setCreateOpen(true);
                }}
              >
                New board
              </button>
            )}
          </div>

          {sidebarTab === "all" && (
            <div className="boards-filters" role="group" aria-label="Filter boards">
              <button
                type="button"
                className={`chip ${filterChip === "recent" ? "chip--active" : ""}`}
                onClick={() => setFilterChip("recent")}
              >
                Recent
              </button>
              <button
                type="button"
                className={`chip ${filterChip === "owned" ? "chip--active" : ""}`}
                onClick={() => setFilterChip("owned")}
              >
                Owned by me
              </button>
              <button
                type="button"
                className={`chip ${filterChip === "shared" ? "chip--active" : ""}`}
                onClick={() => setFilterChip("shared")}
              >
                Shared with me
              </button>
            </div>
          )}

          {error && (
            <div className="form-error" role="alert" style={{ marginTop: 20, maxWidth: 480 }}>
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="boards-grid" aria-label="Loading boards">
              {[0, 1, 2].map((item) => (
                <div key={item} className="skeleton-card">
                  <div className="skeleton-thumb" />
                  <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                    <div className="skeleton-line" style={{ width: "65%" }} />
                    <div className="skeleton-line" style={{ width: "40%" }} />
                  </div>
                </div>
              ))}
            </div>
          ) : visibleBoards.length === 0 ? (
            <div className="empty-state">
              <p style={{ margin: "0 0 16px", color: "var(--graphite)" }}>
                {search.trim()
                  ? "No boards match your search."
                  : sidebarTab === "archived"
                    ? "No archived boards."
                    : "No boards yet. Start with a blank canvas."}
              </p>
              {!search.trim() && sidebarTab === "all" && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setCreateOpen(true)}
                >
                  Create your first board
                </button>
              )}
            </div>
          ) : (
            <div className="boards-grid">
              {visibleBoards.map((board) => (
                <article key={board.id} className="board-card">
                  <Link to={`/boards/${board.id}`} className="board-card-link">
                    <div className="board-card-thumb dot-grid">
                      <BoardSketchPreview boardId={board.id} />
                    </div>
                    <h2 className="board-card-title">{board.title}</h2>
                  </Link>

                  <div className="board-card-footer">
                    <span className="board-card-meta">
                      Edited {formatRelativeTime(board.updated_at)}
                    </span>

                    <div className="board-card-actions">
                      <RolePill role={board.role} />
                      {board.role !== "viewer" && (
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`Actions for ${board.title}`}
                          aria-expanded={menuBoardId === board.id}
                          onClick={() =>
                            setMenuBoardId((cur) => (cur === board.id ? null : board.id))
                          }
                        >
                          <svg
                            width="18"
                            height="18"
                            viewBox="0 0 20 20"
                            fill="none"
                            aria-hidden="true"
                          >
                            <circle cx="5" cy="10" r="1.4" fill="currentColor" />
                            <circle cx="10" cy="10" r="1.4" fill="currentColor" />
                            <circle cx="15" cy="10" r="1.4" fill="currentColor" />
                          </svg>
                        </button>
                      )}

                      {menuBoardId === board.id && (
                        <div className="card-menu" role="menu">
                          <button
                            type="button"
                            className="card-menu-item"
                            role="menuitem"
                            onClick={() => {
                              setMenuBoardId(null);
                              setRenameTarget(board);
                              setRenameTitle(board.title);
                            }}
                          >
                            Rename
                          </button>
                          {board.role === "owner" && (
                            <>
                              <button
                                type="button"
                                className="card-menu-item"
                                role="menuitem"
                                onClick={() => void handleToggleArchive(board)}
                              >
                                {board.is_archived ? "Unarchive" : "Archive"}
                              </button>
                              <button
                                type="button"
                                className="card-menu-item card-menu-item--danger"
                                role="menuitem"
                                onClick={() => {
                                  setMenuBoardId(null);
                                  setDeleteTarget(board);
                                }}
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </main>
      </div>

      {createOpen && (
        <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="new-board-heading">
          <form className="dialog-card" onSubmit={handleCreateBoard}>
            <h2
              id="new-board-heading"
              style={{ margin: "0 0 12px", fontFamily: "var(--font-display)", fontSize: 30, fontWeight: 400 }}
            >
              New board
            </h2>
            <div className="field">
              <label className="field-label" htmlFor="new-board-title">
                Board title
              </label>
              <input
                id="new-board-title"
                className="input"
                type="text"
                autoFocus
                required
                maxLength={200}
                placeholder="Kitchen app wireframes"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
              />
            </div>
            {createError && (
              <div className="form-error" role="alert" style={{ marginTop: 12 }}>
                <span>{createError}</span>
              </div>
            )}
            <div style={{ marginTop: 20, display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={creating}>
                {creating ? "Creating..." : "Create board"}
              </button>
            </div>
          </form>
        </div>
      )}

      {renameTarget && (
        <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="rename-heading">
          <form className="dialog-card" onSubmit={handleRenameSubmit}>
            <h2
              id="rename-heading"
              style={{ margin: "0 0 12px", fontFamily: "var(--font-display)", fontSize: 30, fontWeight: 400 }}
            >
              Rename board
            </h2>
            <div className="field">
              <label className="field-label" htmlFor="rename-board-title">
                Board title
              </label>
              <input
                id="rename-board-title"
                className="input"
                type="text"
                autoFocus
                required
                maxLength={200}
                value={renameTitle}
                onChange={(e) => setRenameTitle(e.target.value)}
              />
            </div>
            <div style={{ marginTop: 20, display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setRenameTarget(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Save title
              </button>
            </div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="delete-heading">
          <div className="dialog-card">
            <h2
              id="delete-heading"
              style={{ margin: "0 0 8px", fontFamily: "var(--font-display)", fontSize: 30, fontWeight: 400 }}
            >
              Delete board
            </h2>
            <p style={{ margin: 0, color: "var(--graphite)" }}>
              Delete &ldquo;{deleteTarget.title}&rdquo; permanently. This cannot be undone.
            </p>
            <div style={{ marginTop: 20, display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void handleDeleteConfirm()}>
                Delete board
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}