import type { BoardRole } from "../types/api";

const ROLE_LABELS: Record<BoardRole, string> = {
  owner: "Owner",
  editor: "Editor",
  viewer: "Viewer",
};

export function RolePill({ role }: { role: BoardRole }) {
  return <span className={`role-pill role-pill--${role}`}>{ROLE_LABELS[role]}</span>;
}