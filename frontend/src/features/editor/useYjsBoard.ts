import { useCallback, useEffect, useRef, useState } from "react";
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from "y-protocols/awareness";
import * as Y from "yjs";

import { refreshAccessToken } from "../../lib/api";
import { pickMarkerColor, type MarkerColor } from "../../lib/collaborators";
import { useAuthStore } from "../../store/authStore";
import type { BoardRole } from "../../types/api";
import type { BoardElement } from "../../types/canvas";

export type SyncStatus = "connecting" | "saving" | "synced" | "offline" | "forbidden";

export interface CollaboratorPresence {
  clientId: number;
  userId: string;
  name: string;
  role: BoardRole;
  color: MarkerColor;
  activity: string;
  selectedId: string | null;
  cursor: { x: number; y: number; updatedAt: number } | null;
}

interface AwarenessUser {
  id: string;
  name: string;
  role: BoardRole;
}

interface RawAwarenessState {
  user?: {
    id: string;
    name: string;
    role: BoardRole;
    color: MarkerColor;
  };
  activity?: string;
  selectedId?: string | null;
  cursor?: { x: number; y: number; updatedAt: number } | null;
}

const MSG_SYNC = 0;
const MSG_UPDATE = 1;
const MSG_AWARENESS = 2;

const API_URL = (import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
const WS_BASE_URL = API_URL.replace(/^http/, "ws");

function buildFrame(msgType: number, payload: Uint8Array): Uint8Array {
  const frame = new Uint8Array(1 + payload.length);
  frame[0] = msgType;
  frame.set(payload, 1);
  return frame;
}

function readSortedElements(yElements: Y.Map<BoardElement>): BoardElement[] {
  return Array.from(yElements.values()).sort(
    (a, b) => (a.z ?? 0) - (b.z ?? 0) || a.id.localeCompare(b.id),
  );
}

export function useYjsBoard(
  boardId: string | undefined,
  enabled: boolean,
  canEdit: boolean,
  currentUser: AwarenessUser | null,
) {
  const [elements, setElements] = useState<BoardElement[]>([]);
  const [peers, setPeers] = useState<CollaboratorPresence[]>([]);
  const [status, setStatus] = useState<SyncStatus>("connecting");
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const docRef = useRef<Y.Doc | null>(null);
  const mapRef = useRef<Y.Map<BoardElement> | null>(null);
  const undoRef = useRef<Y.UndoManager | null>(null);
  const awarenessRef = useRef<Awareness | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const lastCursorSentRef = useRef(0);

  const userId = currentUser?.id;
  const userName = currentUser?.name;
  const userRole = currentUser?.role;

  useEffect(() => {
    if (!boardId || !enabled || !userId || !userName || !userRole) return;

    const ydoc = new Y.Doc();
    const yElements = ydoc.getMap<BoardElement>("elements");
    const undoManager = new Y.UndoManager(yElements, {
      trackedOrigins: new Set(["local"]),
    });
    const awareness = new Awareness(ydoc);

    docRef.current = ydoc;
    mapRef.current = yElements;
    undoRef.current = undoManager;
    awarenessRef.current = awareness;

    awareness.setLocalState({
      user: {
        id: userId,
        name: userName,
        role: userRole,
        color: pickMarkerColor(`${userId}:${ydoc.clientID}`),
      },
      activity: canEdit ? "Online now" : "Viewing",
      selectedId: null,
      cursor: null,
    } satisfies RawAwarenessState);

    let disposed = false;
    let attempt = 0;
    let reconnectTimer: number | undefined;
    let pingTimer: number | undefined;
    let savedTimer: number | undefined;

    function syncReactState() {
      if (disposed) return;
      setElements(readSortedElements(yElements));
      setCanUndo(undoManager.canUndo());
      setCanRedo(undoManager.canRedo());
    }

    function syncPeersState() {
      if (disposed) return;
      const list: CollaboratorPresence[] = [];
      awareness.getStates().forEach((raw, clientId) => {
        if (clientId === ydoc.clientID) return;
        const state = raw as RawAwarenessState | undefined;
        if (!state?.user) return;
        list.push({
          clientId,
          userId: state.user.id,
          name: state.user.name,
          role: state.user.role,
          color: state.user.color,
          activity: state.activity ?? "Online now",
          selectedId: state.selectedId ?? null,
          cursor: state.cursor ?? null,
        });
      });
      setPeers(list);
    }

    yElements.observe(syncReactState);
    undoManager.on("stack-item-added", syncReactState);
    undoManager.on("stack-item-popped", syncReactState);

    function handleAwarenessUpdate(
      { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown,
    ) {
      syncPeersState();
      if (origin === "remote") return;
      const changed = [...added, ...updated, ...removed];
      const ws = wsRef.current;
      if (changed.length > 0 && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(buildFrame(MSG_AWARENESS, encodeAwarenessUpdate(awareness, changed)));
      }
    }

    awareness.on("update", handleAwarenessUpdate);

    function markSavingThenSynced() {
      if (disposed) return;
      setStatus((cur) => (cur === "offline" || cur === "forbidden" ? cur : "saving"));
      if (savedTimer !== undefined) window.clearTimeout(savedTimer);
      savedTimer = window.setTimeout(() => {
        if (!disposed && wsRef.current?.readyState === WebSocket.OPEN) {
          setStatus("synced");
        }
      }, 2200);
    }

    function handleDocUpdate(update: Uint8Array, origin: unknown) {
      if (origin === "remote") return;
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(buildFrame(MSG_UPDATE, update));
        markSavingThenSynced();
      }
    }

    ydoc.on("update", handleDocUpdate);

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
      ws.binaryType = "arraybuffer";
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        attempt = 0;
        setStatus("synced");

        if (canEdit && yElements.size > 0) {
          ws.send(buildFrame(MSG_UPDATE, Y.encodeStateAsUpdate(ydoc)));
        }
        ws.send(buildFrame(MSG_AWARENESS, encodeAwarenessUpdate(awareness, [ydoc.clientID])));

        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, 25000);
      };

      ws.onmessage = (event) => {
        if (typeof event.data === "string") return;
        const bytes = new Uint8Array(event.data as ArrayBuffer);
        if (bytes.length === 0) return;

        const msgType = bytes[0];
        const payload = bytes.subarray(1);
        if (msgType === MSG_SYNC || msgType === MSG_UPDATE) {
          Y.applyUpdate(ydoc, payload, "remote");
        } else if (msgType === MSG_AWARENESS) {
          applyAwarenessUpdate(awareness, payload, "remote");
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

    function handleBeforeUnload() {
      removeAwarenessStates(awareness, [ydoc.clientID], "local");
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    void connect(false);

    return () => {
      disposed = true;
      window.removeEventListener("beforeunload", handleBeforeUnload);
      clearTimers();
      if (savedTimer !== undefined) window.clearTimeout(savedTimer);
      removeAwarenessStates(awareness, [ydoc.clientID], "local");
      awareness.off("update", handleAwarenessUpdate);
      awareness.destroy();
      ydoc.off("update", handleDocUpdate);
      yElements.unobserve(syncReactState);
      undoManager.destroy();
      ydoc.destroy();
      docRef.current = null;
      mapRef.current = null;
      undoRef.current = null;
      awarenessRef.current = null;

      const current = wsRef.current;
      wsRef.current = null;
      if (current && (current.readyState === WebSocket.OPEN || current.readyState === WebSocket.CONNECTING)) {
        current.close();
      }
    };
  }, [boardId, enabled, canEdit, userId, userName, userRole]);

  const applyLocalChanges = useCallback((next: BoardElement[]) => {
    const ydoc = docRef.current;
    const yElements = mapRef.current;
    if (!ydoc || !yElements) return;

    const prevMap = new Map<string, BoardElement>();
    let maxZ = 0;
    yElements.forEach((val, key) => {
      prevMap.set(key, val);
      if ((val.z ?? 0) > maxZ) maxZ = val.z ?? 0;
    });
    const nextIds = new Set(next.map((el) => el.id));

    ydoc.transact(() => {
      for (const item of next) {
        if (prevMap.get(item.id) !== item) {
          const withOrder = item.z === undefined ? { ...item, z: ++maxZ } : item;
          yElements.set(item.id, withOrder);
        }
      }
      for (const key of prevMap.keys()) {
        if (!nextIds.has(key)) {
          yElements.delete(key);
        }
      }
    }, "local");
  }, []);

  const undo = useCallback(() => {
    undoRef.current?.undo();
  }, []);

  const redo = useCallback(() => {
    undoRef.current?.redo();
  }, []);

  const updateCursor = useCallback((point: { x: number; y: number } | null) => {
    const awareness = awarenessRef.current;
    if (!awareness) return;
    const now = Date.now();
    if (point !== null && now - lastCursorSentRef.current < 40) return;
    lastCursorSentRef.current = now;
    awareness.setLocalStateField("cursor", point ? { ...point, updatedAt: now } : null);
  }, []);

  const updatePresence = useCallback(
    (fields: { selectedId?: string | null; activity?: string }) => {
      const awareness = awarenessRef.current;
      if (!awareness) return;
      if (fields.selectedId !== undefined) {
        awareness.setLocalStateField("selectedId", fields.selectedId);
      }
      if (fields.activity !== undefined) {
        awareness.setLocalStateField("activity", fields.activity);
      }
    },
    [],
  );

  return {
    elements,
    peers,
    status,
    canUndo,
    canRedo,
    applyLocalChanges,
    undo,
    redo,
    updateCursor,
    updatePresence,
  };
}