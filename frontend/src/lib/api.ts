import { useAuthStore } from "../store/authStore";
import type { Board, BoardLink, BoardRole, TokenResponse, User } from "../types/api";

const API_URL = (import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function extractErrorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as {
      detail?: string | Array<{ msg?: string }>;
    };
    if (typeof data.detail === "string") return data.detail;
    if (Array.isArray(data.detail) && data.detail[0]?.msg) return data.detail[0].msg;
  } catch {
    // Non-JSON response body
  }
  return `Request failed (${res.status})`;
}

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const { refreshToken, setTokens, clearSession } = useAuthStore.getState();
    if (!refreshToken) {
      clearSession();
      return null;
    }

    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });

    if (!res.ok) {
      clearSession();
      return null;
    }

    const tokens = (await res.json()) as TokenResponse;
    setTokens(tokens);
    return tokens.access_token;
  })().finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}

interface RequestOptions extends RequestInit {
  auth?: boolean;
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { auth = true, headers, ...rest } = options;

  const makeRequest = (token: string | null) => {
    const reqHeaders = new Headers(headers);
    if (rest.body && !reqHeaders.has("Content-Type")) {
      reqHeaders.set("Content-Type", "application/json");
    }
    if (auth && token) {
      reqHeaders.set("Authorization", `Bearer ${token}`);
    }
    return fetch(`${API_URL}${path}`, { ...rest, headers: reqHeaders });
  };

  let res = await makeRequest(useAuthStore.getState().accessToken);

  if (auth && res.status === 401) {
    const freshToken = await refreshAccessToken();
    if (freshToken) {
      res = await makeRequest(freshToken);
    }
  }

  if (!res.ok) {
    throw new ApiError(res.status, await extractErrorMessage(res));
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

export const authApi = {
  register(payload: { email: string; password: string; display_name: string }): Promise<User> {
    return apiFetch<User>("/auth/register", {
      method: "POST",
      auth: false,
      body: JSON.stringify(payload),
    });
  },

  login(payload: { email: string; password: string }): Promise<TokenResponse> {
    return apiFetch<TokenResponse>("/auth/login", {
      method: "POST",
      auth: false,
      body: JSON.stringify(payload),
    });
  },

  me(): Promise<User> {
    return apiFetch<User>("/auth/me");
  },

  async logout(): Promise<void> {
    const { refreshToken, clearSession } = useAuthStore.getState();
    try {
      if (refreshToken) {
        await apiFetch<void>("/auth/logout", {
          method: "POST",
          auth: false,
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
      }
    } finally {
      clearSession();
    }
  },
};

export const boardsApi = {
  list(includeArchived = true): Promise<Board[]> {
    const query = includeArchived ? "?include_archived=true" : "";
    return apiFetch<Board[]>(`/boards${query}`);
  },

  create(title: string): Promise<Board> {
    return apiFetch<Board>("/boards", {
      method: "POST",
      body: JSON.stringify({ title }),
    });
  },

  get(boardId: string): Promise<Board> {
    return apiFetch<Board>(`/boards/${boardId}`);
  },

  update(
    boardId: string,
    payload: { title?: string; is_archived?: boolean },
  ): Promise<Board> {
    return apiFetch<Board>(`/boards/${boardId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  remove(boardId: string): Promise<void> {
    return apiFetch<void>(`/boards/${boardId}`, {
      method: "DELETE",
    });
  },
};

export const linksApi = {
  list(boardId: string): Promise<BoardLink[]> {
    return apiFetch<BoardLink[]>(`/boards/${boardId}/links`);
  },

  create(
    boardId: string,
    payload: { role: Exclude<BoardRole, "owner">; expires_in_hours?: number | null },
  ): Promise<BoardLink> {
    return apiFetch<BoardLink>(`/boards/${boardId}/links`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  revoke(boardId: string, linkId: string): Promise<void> {
    return apiFetch<void>(`/boards/${boardId}/links/${linkId}`, {
      method: "DELETE",
    });
  },

  join(token: string): Promise<Board> {
    return apiFetch<Board>(`/join/${encodeURIComponent(token)}`, {
      method: "POST",
    });
  },
};

export async function hydrateAuth(): Promise<void> {
  const { accessToken, refreshToken, setUser, clearSession, setReady } =
    useAuthStore.getState();
  if (!accessToken && !refreshToken) {
    setReady(true);
    return;
  }
  try {
    const user = await authApi.me();
    setUser(user);
  } catch {
    clearSession();
  } finally {
    setReady(true);
  }
}