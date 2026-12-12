export type BoardRole = "owner" | "editor" | "viewer";

export interface User {
  id: string;
  email: string;
  display_name: string;
  avatar_url: string | null;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

export interface Board {
  id: string;
  owner_id: string;
  title: string;
  is_archived: boolean;
  role: BoardRole;
  created_at: string;
  updated_at: string;
}

export interface BoardLink {
  id: string;
  board_id: string;
  token: string;
  role: BoardRole;
  expires_at: string | null;
}