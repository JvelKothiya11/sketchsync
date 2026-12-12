import { create } from "zustand";

import type { TokenResponse, User } from "../types/api";

const STORAGE_KEY = "sketchsync.auth";

interface StoredTokens {
  accessToken: string;
  refreshToken: string;
}

function loadStoredTokens(): StoredTokens | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTokens>;
    if (typeof parsed.accessToken === "string" && typeof parsed.refreshToken === "string") {
      return { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken };
    }
    return null;
  } catch {
    return null;
  }
}

function saveStoredTokens(tokens: StoredTokens | null): void {
  if (!tokens) {
    localStorage.removeItem(STORAGE_KEY);
    return;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
}

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  isReady: boolean;
  setSession: (tokens: TokenResponse, user?: User | null) => void;
  setTokens: (tokens: TokenResponse) => void;
  setUser: (user: User | null) => void;
  setReady: (ready: boolean) => void;
  clearSession: () => void;
}

const initialTokens = loadStoredTokens();

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  accessToken: initialTokens?.accessToken ?? null,
  refreshToken: initialTokens?.refreshToken ?? null,
  isReady: initialTokens === null,

  setSession: (tokens, user = null) => {
    const next = { accessToken: tokens.access_token, refreshToken: tokens.refresh_token };
    saveStoredTokens(next);
    set({ ...next, user });
  },

  setTokens: (tokens) => {
    const next = { accessToken: tokens.access_token, refreshToken: tokens.refresh_token };
    saveStoredTokens(next);
    set(next);
  },

  setUser: (user) => set({ user }),

  setReady: (isReady) => set({ isReady }),

  clearSession: () => {
    saveStoredTokens(null);
    set({ user: null, accessToken: null, refreshToken: null, isReady: true });
  },
}));