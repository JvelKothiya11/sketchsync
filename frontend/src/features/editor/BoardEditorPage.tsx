import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { BrandMark } from "../../components/BrandMark";
import { RolePill } from "../../components/RolePill";
import {
  EraserIcon,
  PenIcon,
  RedoIcon,
  SelectIcon,
  ShapeKindIcon,
  ShapesIcon,
  StickyIcon,
  TextIcon,
  UndoIcon,
} from "../../components/ToolIcons";
import { ApiError, boardsApi } from "../../lib/api";
import { getInitials } from "../../lib/format";
import { useAuthStore } from "../../store/authStore";
import type { Board } from "../../types/api";
import {
  STROKE_COLORS,
  type ShapeKind,
  type ToolType,
} from "../../types/canvas";
import { EditorCanvas } from "./EditorCanvas";
import { useYjsBoard } from "./useYjsBoard";
import "./BoardEditorPage.css";

const SHAPE_OPTIONS: Array<{ kind: ShapeKind; label: string }> = [
  { kind: "rect", label: "Rectangle" },
  { kind: "ellipse", label: "Ellipse" },
  { kind: "line", label: "Line" },
  { kind: "arrow", label: "Arrow" },
];

export function BoardEditorPage() {
  const { boardId } = useParams();
  const user = useAuthStore((state) => state.user);

  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tool, setTool] = useState<ToolType>("pen");
  const [shapeKind, setShapeKind] = useState<ShapeKind>("rect");
  const [shapesOpen, setShapesOpen] = useState(false);
  const [strokeColor, setStrokeColor] = useState<string>(STROKE_COLORS[0].hex);
  const [scale, setScale] = useState(1);
  const [shareNoteOpen, setShareNoteOpen] = useState(false);

  useEffect(() => {
    if (!boardId) return;
    let active = true;
    boardsApi
      .get(boardId)
      .then((data) => {
        if (active) setBoard(data);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : "Could not load board.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [boardId]);

  const canEdit = board !== null && board.role !== "viewer";

  const {
    elements,
    peers,
    status: syncStatus,
    canUndo,
    canRedo,
    applyLocalChanges,
    undo,
    redo,
    updateCursor,
    updatePresence,
  } = useYjsBoard(
    boardId,
    board !== null,
    canEdit,
    user && board ? { id: user.id, name: user.display_name, role: board.role } : null,
  );

  useEffect(() => {
    function handleToolShortcut(e: KeyboardEvent) {
      if (!canEdit) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }

      const key = e.key.toLowerCase();
      if (key === "v") setTool("select");
      else if (key === "p") setTool("pen");
      else if (key === "s") setTool("sticky");
      else if (key === "t") setTool("text");
      else if (key === "e") setTool("eraser");
      else if (key === "r") setTool("shape");
    }
    window.addEventListener("keydown", handleToolShortcut);
    return () => window.removeEventListener("keydown", handleToolShortcut);
  }, [canEdit, undo, redo]);

  if (loading) {
    return (
      <div className="dot-grid" style={{ minHeight: "100%", padding: 48, color: "var(--muted)" }}>
        Opening board...
      </div>
    );
  }

  if (error || !board) {
    return (
      <div style={{ minHeight: "100%", display: "flex", flexDirection: "column" }}>
        <header className="topbar">
          <BrandMark to="/boards" />
        </header>
        <main className="dot-grid" style={{ flex: 1, padding: "40px 48px" }}>
          <div className="form-error" role="alert" style={{ maxWidth: 420 }}>
            <span>{error ?? "Board not found."}</span>
          </div>
          <Link to="/boards" className="btn btn-secondary" style={{ marginTop: 16 }}>
            Back to boards
          </Link>
        </main>
      </div>
    );
  }

  return (
    <div className="editor-shell">
      <header className="topbar">
        <div className="editor-topbar-left">
          <BrandMark to="/boards" />
          <span className="topbar-divider" aria-hidden="true" />
          <nav className="editor-breadcrumb" aria-label="Breadcrumb">
            <Link to="/boards">Boards</Link>
            <span style={{ color: "var(--muted)" }}>/</span>
            <span className="editor-board-title">{board.title}</span>
          </nav>

          <span className={`save-status ${syncStatus === "offline" ? "save-status--offline" : ""}`}>
            <span
              className={`save-dot ${syncStatus === "synced" || syncStatus === "saving" ? "" : "save-dot--faint"}`}
              aria-hidden="true"
            />
            <span>
              {syncStatus === "synced"
                ? canEdit
                  ? "Saved just now"
                  : "View only"
                : syncStatus === "saving"
                  ? "Saving..."
                  : syncStatus === "connecting"
                    ? "Connecting..."
                    : syncStatus === "forbidden"
                      ? "Access denied"
                      : "Offline, changes will sync"}
            </span>
          </span>
        </div>

        <div className="editor-topbar-right">
          <div className="avatar-stack" aria-label="Active collaborators">
            <div className="avatar-circle" title={`${user?.display_name ?? ""} (you)`}>
              {getInitials(user?.display_name ?? "")}
            </div>
            {peers.slice(0, 3).map((peer) => (
              <div
                key={peer.clientId}
                className="avatar-circle"
                title={peer.name}
                style={{ background: peer.color.bg, color: peer.color.fg }}
              >
                {getInitials(peer.name)}
              </div>
            ))}
            {peers.length > 3 && (
              <div className="avatar-circle avatar-overflow">+{peers.length - 3}</div>
            )}
          </div>
          <button
            type="button"
            className="btn btn-primary editor-share-btn"
            onClick={() => setShareNoteOpen((open) => !open)}
          >
            Share
          </button>
        </div>
      </header>

      <div className="editor-body">
        <div style={{ flex: 1, minWidth: 0, position: "relative", display: "flex" }}>
          <EditorCanvas
            elements={elements}
            onChange={applyLocalChanges}
            tool={tool}
            shapeKind={shapeKind}
            strokeColor={strokeColor}
            canEdit={canEdit}
            authorName={user?.display_name ?? "You"}
            scale={scale}
            onScaleChange={setScale}
            peers={peers}
            onCursorMove={updateCursor}
            onPresenceChange={updatePresence}
          />

          {canEdit && (
            <div className="tool-palette" role="toolbar" aria-label="Drawing tools">
              <button
                type="button"
                className={`tool-btn ${tool === "select" ? "tool-btn--active" : ""}`}
                aria-label="Select (V)"
                title="Select (V)"
                onClick={() => {
                  setTool("select");
                  setShapesOpen(false);
                }}
              >
                <SelectIcon />
              </button>
              <button
                type="button"
                className={`tool-btn ${tool === "pen" ? "tool-btn--active" : ""}`}
                aria-label="Pen (P)"
                title="Pen (P)"
                onClick={() => {
                  setTool("pen");
                  setShapesOpen(false);
                }}
              >
                <PenIcon />
              </button>
              <button
                type="button"
                className={`tool-btn ${tool === "shape" ? "tool-btn--active" : ""}`}
                aria-label="Shapes (R)"
                title="Shapes (R)"
                onClick={() => {
                  setTool("shape");
                  setShapesOpen((open) => !open);
                }}
              >
                <ShapesIcon />
              </button>
              <button
                type="button"
                className={`tool-btn ${tool === "text" ? "tool-btn--active" : ""}`}
                aria-label="Text (T)"
                title="Text (T)"
                onClick={() => {
                  setTool("text");
                  setShapesOpen(false);
                }}
              >
                <TextIcon />
              </button>
              <button
                type="button"
                className={`tool-btn ${tool === "sticky" ? "tool-btn--active" : ""}`}
                aria-label="Sticky note (S)"
                title="Sticky note (S)"
                onClick={() => {
                  setTool("sticky");
                  setShapesOpen(false);
                }}
              >
                <StickyIcon />
              </button>
              <button
                type="button"
                className={`tool-btn ${tool === "eraser" ? "tool-btn--active" : ""}`}
                aria-label="Eraser (E)"
                title="Eraser (E)"
                onClick={() => {
                  setTool("eraser");
                  setShapesOpen(false);
                }}
              >
                <EraserIcon />
              </button>

              <span className="tool-divider" aria-hidden="true" />

              {STROKE_COLORS.map((swatch) => (
                <button
                  key={swatch.hex}
                  type="button"
                  className={`swatch-btn ${strokeColor === swatch.hex ? "swatch-btn--active" : ""}`}
                  style={{ background: swatch.hex }}
                  aria-label={`${swatch.name} ink`}
                  title={swatch.name}
                  onClick={() => setStrokeColor(swatch.hex)}
                />
              ))}

              {shapesOpen && (
                <div className="shape-flyout" role="group" aria-label="Shape options">
                  {SHAPE_OPTIONS.map((opt) => (
                    <button
                      key={opt.kind}
                      type="button"
                      className={`tool-btn ${shapeKind === opt.kind ? "tool-btn--active" : ""}`}
                      aria-label={opt.label}
                      title={opt.label}
                      onClick={() => {
                        setShapeKind(opt.kind);
                        setTool("shape");
                        setShapesOpen(false);
                      }}
                    >
                      <ShapeKindIcon kind={opt.kind} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="bottom-left-controls">
            {canEdit && (
              <div className="zoom-pill" role="group" aria-label="History controls">
                <button
                  type="button"
                  className="zoom-btn"
                  aria-label="Undo (Ctrl+Z)"
                  title="Undo (Ctrl+Z)"
                  disabled={!canUndo}
                  onClick={undo}
                >
                  <UndoIcon />
                </button>
                <button
                  type="button"
                  className="zoom-btn"
                  aria-label="Redo (Ctrl+Shift+Z)"
                  title="Redo (Ctrl+Shift+Z)"
                  disabled={!canRedo}
                  onClick={redo}
                >
                  <RedoIcon />
                </button>
              </div>
            )}

            <div className="zoom-pill" role="group" aria-label="Zoom controls">
              <button
                type="button"
                className="zoom-btn"
                aria-label="Zoom out"
                onClick={() => setScale((s) => Math.max(0.25, Number((s - 0.15).toFixed(2))))}
              >
                -
              </button>
              <button
                type="button"
                className="zoom-label"
                aria-label="Reset zoom to 100%"
                onClick={() => setScale(1)}
              >
                {Math.round(scale * 100)}%
              </button>
              <button
                type="button"
                className="zoom-btn"
                aria-label="Zoom in"
                onClick={() => setScale((s) => Math.min(2.5, Number((s + 0.15).toFixed(2))))}
              >
                +
              </button>
            </div>
          </div>

          {shareNoteOpen && (
            <div
              role="status"
              style={{
                position: "absolute",
                top: 16,
                right: 16,
                zIndex: 20,
                padding: "12px 14px",
                background: "var(--surface)",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius-panel)",
                boxShadow: "var(--shadow-float)",
                fontSize: 13,
                color: "var(--graphite)",
              }}
            >
              Share links are coming in the access step.
            </div>
          )}
        </div>

        <aside className="editor-panel" aria-label="Board details">
          <div>
            <h2 className="panel-section-label">People {1 + peers.length}</h2>
            <div className="person-row">
              <div className="person-meta">
                <div className="avatar-circle">{getInitials(user?.display_name ?? "")}</div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 500 }}>
                    {user?.display_name} <span style={{ color: "var(--muted)" }}>(you)</span>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>
                    {canEdit ? "Online now" : "Viewing"}
                  </div>
                </div>
              </div>
              <RolePill role={board.role} />
            </div>

            {peers.map((peer) => (
              <div key={peer.clientId} className="person-row">
                <div className="person-meta">
                  <div
                    className="avatar-circle"
                    style={{ background: peer.color.bg, color: peer.color.fg }}
                  >
                    {getInitials(peer.name)}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 500 }}>{peer.name}</div>
                    <div style={{ fontSize: 12, color: "var(--muted)" }}>{peer.activity}</div>
                  </div>
                </div>
                <RolePill role={peer.role} />
              </div>
            ))}
          </div>

          <div className="comments-section">
            <div>
              <h2 className="panel-section-label">Comments 0</h2>
              <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>No comments yet.</p>
            </div>
            <input
              type="text"
              aria-label="Add a comment"
              className="input"
              placeholder="Add a comment..."
              disabled
            />
          </div>
        </aside>
      </div>
    </div>
  );
}