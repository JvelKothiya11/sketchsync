import { useEffect, useRef, useState } from "react";

import { refreshAccessToken } from "../../lib/api";
import { useAuthStore } from "../../store/authStore";
import type { BoardElement } from "../../types/canvas";

export type SocketStatus = "connecting" | "connected" | "offline" | "forbidden";

export type WsOutgoingMessage =
  | { type: "element:upsert"; element: BoardElement }
  | { type: "element:delete"; id: string };

type WsIncomingMessage =
  | { type: "pong" }
  | { type: "element:upsert"; element: BoardElement; sender_id: string }
  | { type: "element:delete"; id: string; sender_id: string };

const API_URL = (import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
const WS_BASE_URL = API_URL.replace(/^http/, "ws");

export function useBoardSocket(
  boardId: string | undefined,
  enabled: boolean,
  onRemoteMessage: (msg: WsIncomingMessage) => void,
) {
  const [status, setStatus] = useState<SocketStatus>("connecting");
  const wsRef = useRef<WebSocket | null>(null);
  const onMessageRef = useRef(onRemoteMessage);
  onMessageRef.current = onRemoteMessage;

  useEffect(() => {
    if (!boardId || !enabled) return;

    let disposed = false;
    let attempt = 0;
    let reconnectTimer: number | undefined;
    let pingTimer: number | undefined;

    function clearTimers() {
      if (reconnectTimer !== undefined) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = undefined;
      }
      if (pingTimer !== undefined) {
        window.clearInterval(pingTimer);
        pingTimer = undefined;
      }
    }

    async function connect(forceRefresh = false) {
      if (disposed) return;

      let token = useAuthStore.getState().accessToken;
      if (forceRefresh || !token) {
        token = await refreshAccessToken();
      }
      if (disposed) return;
      if (!token) {
        setStatus("offline");
        return;
      }

      setStatus(attempt === 0 ? "connecting" : "offline");
      const url = `${WS_BASE_URL}/ws/boards/${boardId}?token=${encodeURIComponent(token)}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        attempt = 0;
        setStatus("connected");
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, 25000);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string) as WsIncomingMessage;
          if (data.type === "pong") return;
          onMessageRef.current(data);
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onclose = (event) => {
        clearTimers();
        if (wsRef.current === ws) wsRef.current = null;
        if (disposed) return;

        if (event.code === 4403) {
          setStatus("forbidden");
          return;
        }

        setStatus("offline");
        if (event.code === 4401) {
          attempt += 1;
          const delay = Math.min(15000, 1000 * 2 ** Math.min(attempt, 4));
          reconnectTimer = window.setTimeout(() => void connect(true), delay);
          return;
        }

        const baseDelay = Math.min(15000, 1000 * 2 ** Math.min(attempt, 4));
        const jitter = Math.floor(Math.random() * 400);
        attempt += 1;
        reconnectTimer = window.setTimeout(() => void connect(false), baseDelay + jitter);
      };
    }

    void connect(false);

    return () => {
      disposed = true;
      clearTimers();
      const current = wsRef.current;
      wsRef.current = null;
      if (current && (current.readyState === WebSocket.OPEN || current.readyState === WebSocket.CONNECTING)) {
        current.close();
      }
    };
  }, [boardId, enabled]);

  function send(message: WsOutgoingMessage) {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  return { status, send };
}