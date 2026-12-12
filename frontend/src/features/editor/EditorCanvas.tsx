import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type Konva from "konva";
import { Arrow, Ellipse, Group, Layer, Line, Rect, Stage, Text, Transformer } from "react-konva";

import {
  STICKY_TINTS,
  type BoardElement,
  type ShapeKind,
  type StickyTint,
  type ToolType,
} from "../../types/canvas";
import type { CollaboratorPresence } from "./useYjsBoard";

export interface EditorCanvasHandle {
  exportPng: (title: string) => void;
}

interface EditorCanvasProps {
  elements: BoardElement[];
  onChange: (next: BoardElement[]) => void;
  tool: ToolType;
  shapeKind: ShapeKind;
  strokeColor: string;
  canEdit: boolean;
  authorName: string;
  scale: number;
  onScaleChange: (nextScale: number) => void;
  peers: CollaboratorPresence[];
  onCursorMove: (point: { x: number; y: number } | null) => void;
  onPresenceChange: (fields: { selectedId?: string | null; activity?: string }) => void;
}

interface TextDraft {
  id: string | null;
  kind: "text" | "sticky";
  x: number;
  y: number;
  value: string;
  tint: StickyTint;
}

const STICKY_ORDER: StickyTint[] = ["yellow", "blue", "green", "peach"];

function getWorldPoint(stage: Konva.Stage): { x: number; y: number } | null {
  const pointer = stage.getPointerPosition();
  if (!pointer) return null;
  return {
    x: (pointer.x - stage.x()) / stage.scaleX(),
    y: (pointer.y - stage.y()) / stage.scaleY(),
  };
}

function toSafeFilename(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "sketchsync-board";
}

export const EditorCanvas = forwardRef<EditorCanvasHandle, EditorCanvasProps>(function EditorCanvas(
  {
    elements,
    onChange,
    tool,
    shapeKind,
    strokeColor,
    canEdit,
    authorName,
    scale,
    onScaleChange,
    peers,
    onCursorMove,
    onPresenceChange,
  },
  ref,
) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const nodeRefs = useRef<Map<string, Konva.Node>>(new Map());
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [size, setSize] = useState({ width: 800, height: 600 });
  const [stagePos, setStagePos] = useState({ x: 0, y: 0 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawing, setDrawing] = useState<BoardElement | null>(null);
  const [isErasing, setIsErasing] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const stickyCounter = useRef(0);
  const panStart = useRef<{ x: number; y: number } | null>(null);
  const shapeOrigin = useRef<{ x: number; y: number } | null>(null);
  const justDismissedTextRef = useRef(false);

  const isEditingText = textDraft !== null;
  const idleActivity = canEdit ? "Online now" : "Viewing";

  useImperativeHandle(ref, () => ({
    exportPng(title: string) {
      const stage = stageRef.current;
      if (!stage) return;

      const tr = transformerRef.current;
      const wasVisible = tr?.visible() ?? false;
      if (tr && wasVisible) {
        tr.hide();
        tr.getLayer()?.batchDraw();
      }

      const dataUrl = stage.toDataURL({ pixelRatio: 2 });

      if (tr && wasVisible) {
        tr.show();
        tr.getLayer()?.batchDraw();
      }

      const img = new Image();
      img.onload = () => {
        const out = document.createElement("canvas");
        out.width = img.width;
        out.height = img.height;
        const ctx = out.getContext("2d");
        if (!ctx) return;
        ctx.fillStyle = "#F4EFE6";
        ctx.fillRect(0, 0, out.width, out.height);
        ctx.drawImage(img, 0, 0);

        const link = document.createElement("a");
        link.download = `${toSafeFilename(title)}.png`;
        link.href = out.toDataURL("image/png");
        link.click();
      };
      img.src = dataUrl;
    },
  }));

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 2000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    onPresenceChange({ selectedId });
  }, [selectedId, onPresenceChange]);

  useEffect(() => {
    const tr = transformerRef.current;
    if (!tr) return;

    if (!canEdit || tool !== "select" || !selectedId) {
      tr.nodes([]);
      tr.getLayer()?.batchDraw();
      return;
    }

    const selectedItem = elements.find((el) => el.id === selectedId);
    const resizable =
      selectedItem &&
      (selectedItem.type === "sticky" ||
        selectedItem.type === "text" ||
        (selectedItem.type === "shape" &&
          (selectedItem.shape === "rect" || selectedItem.shape === "ellipse")));

    const node = resizable ? nodeRefs.current.get(selectedId) : undefined;
    tr.nodes(node ? [node] : []);
    tr.getLayer()?.batchDraw();
  }, [canEdit, elements, selectedId, tool]);

  const remoteSelections = useMemo(() => {
    const map = new Map<string, string>();
    for (const peer of peers) {
      if (peer.selectedId && !map.has(peer.selectedId)) {
        map.set(peer.selectedId, peer.color.bg);
      }
    }
    return map;
  }, [peers]);

  useEffect(() => {
    if (!isEditingText) return;
    const frameId = requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
    return () => cancelAnimationFrame(frameId);
  }, [isEditingText]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) {
        setSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      if (e.code === "Space") {
        e.preventDefault();
        setSpacePressed(true);
      }
      if ((e.key === "Backspace" || e.key === "Delete") && selectedId && canEdit) {
        onChange(elements.filter((item) => item.id !== selectedId));
        setSelectedId(null);
      }
      if (e.key === "Escape") {
        setSelectedId(null);
        setTextDraft(null);
        onPresenceChange({ activity: idleActivity });
      }
    }

    function handleKeyUp(e: KeyboardEvent) {
      if (e.code === "Space") setSpacePressed(false);
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [canEdit, elements, idleActivity, onChange, onPresenceChange, selectedId]);

  function commitTextDraft() {
    if (!textDraft) return;
    const trimmed = textDraft.value.trim();
    if (trimmed) {
      if (textDraft.id) {
        onChange(
          elements.map((item) =>
            item.id === textDraft.id ? { ...item, text: trimmed } : item,
          ),
        );
      } else if (textDraft.kind === "text") {
        onChange([
          ...elements,
          {
            id: crypto.randomUUID(),
            type: "text",
            x: textDraft.x,
            y: textDraft.y,
            text: trimmed,
            color: strokeColor,
            fontSize: 18,
          },
        ]);
      } else {
        onChange([
          ...elements,
          {
            id: crypto.randomUUID(),
            type: "sticky",
            x: textDraft.x,
            y: textDraft.y,
            width: 210,
            height: 150,
            text: trimmed,
            tint: textDraft.tint,
            author: authorName,
            rotation: (stickyCounter.current % 2 === 0 ? -1 : 1) * 1.2,
          },
        ]);
      }
    }
    setTextDraft(null);
    onPresenceChange({ activity: idleActivity });
  }

  function handlePointerDown(e: Konva.KonvaEventObject<PointerEvent>) {
    const stage = stageRef.current;
    if (!stage) return;

    if (textDraft) {
      justDismissedTextRef.current = true;
      return;
    }

    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    if (!canEdit || spacePressed) {
      setIsPanning(true);
      panStart.current = { x: pointer.x - stagePos.x, y: pointer.y - stagePos.y };
      return;
    }

    const world = getWorldPoint(stage);
    if (!world) return;

    if (tool === "select") {
      if (e.target === stage) setSelectedId(null);
      return;
    }

    if (tool === "eraser") {
      setIsErasing(true);
      return;
    }

    if (tool === "text" || tool === "sticky") {
      return;
    }

    if (tool === "pen") {
      onPresenceChange({ activity: "Drawing" });
      setDrawing({
        id: crypto.randomUUID(),
        type: "pen",
        x: 0,
        y: 0,
        points: [world.x, world.y],
        stroke: strokeColor,
        strokeWidth: 2.5,
      });
      return;
    }

    if (tool === "shape") {
      onPresenceChange({ activity: "Drawing" });
      shapeOrigin.current = world;
      setDrawing({
        id: crypto.randomUUID(),
        type: "shape",
        shape: shapeKind,
        x: world.x,
        y: world.y,
        width: 0,
        height: 0,
        stroke: strokeColor,
        strokeWidth: 2,
      });
    }
  }

  function handlePointerMove() {
    const stage = stageRef.current;
    if (!stage) return;

    if (isPanning && panStart.current) {
      const pointer = stage.getPointerPosition();
      if (pointer) {
        setStagePos({
          x: pointer.x - panStart.current.x,
          y: pointer.y - panStart.current.y,
        });
      }
      return;
    }

    const world = getWorldPoint(stage);
    if (!world) return;
    onCursorMove(world);

    if (!drawing) return;
    if (drawing.type === "pen") {
      setDrawing({ ...drawing, points: [...drawing.points, world.x, world.y] });
    } else if (drawing.type === "shape" && shapeOrigin.current) {
      setDrawing({
        ...drawing,
        width: world.x - shapeOrigin.current.x,
        height: world.y - shapeOrigin.current.y,
      });
    }
  }

  function handlePointerUp() {
    setIsPanning(false);
    setIsErasing(false);
    panStart.current = null;
    shapeOrigin.current = null;

    if (drawing) {
      if (drawing.type === "pen" && drawing.points.length >= 4) {
        onChange([...elements, drawing]);
      } else if (
        drawing.type === "shape" &&
        (Math.abs(drawing.width) > 4 || Math.abs(drawing.height) > 4)
      ) {
        onChange([...elements, drawing]);
      }
      setDrawing(null);
      onPresenceChange({ activity: idleActivity });
    }
  }

  function handleStageClick() {
    if (justDismissedTextRef.current) {
      justDismissedTextRef.current = false;
      return;
    }
    if (!canEdit || spacePressed || textDraft) return;
    if (tool !== "text" && tool !== "sticky") return;

    const stage = stageRef.current;
    if (!stage) return;
    const world = getWorldPoint(stage);
    if (!world) return;

    if (tool === "text") {
      onPresenceChange({ activity: "Typing text" });
      setTextDraft({ id: null, kind: "text", x: world.x, y: world.y, value: "", tint: "yellow" });
      return;
    }

    const tint = STICKY_ORDER[stickyCounter.current % STICKY_ORDER.length];
    stickyCounter.current += 1;
    onPresenceChange({ activity: "Editing a sticky note" });
    setTextDraft({ id: null, kind: "sticky", x: world.x, y: world.y, value: "", tint });
  }

  function handleWheel(e: Konva.KonvaEventObject<WheelEvent>) {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    if (e.evt.ctrlKey || e.evt.metaKey) {
      const factor = e.evt.deltaY > 0 ? 0.92 : 1.08;
      const next = Math.min(2.5, Math.max(0.25, Number((scale * factor).toFixed(2))));
      onScaleChange(next);
    } else {
      setStagePos((prev) => ({ x: prev.x - e.evt.deltaX, y: prev.y - e.evt.deltaY }));
    }
  }

  function eraseElement(id: string) {
    if (!canEdit || tool !== "eraser") return;
    onChange(elements.filter((item) => item.id !== id));
  }

  function registerNode(id: string, preview: boolean) {
    return (node: Konva.Node | null) => {
      if (preview) return;
      if (node) nodeRefs.current.set(id, node);
      else nodeRefs.current.delete(id);
    };
  }

  function renderElement(item: BoardElement, preview = false) {
    const isSelected = !preview && selectedId === item.id;
    const remoteColor = !preview ? remoteSelections.get(item.id) : undefined;
    const highlightColor = isSelected ? "#2459D6" : remoteColor;

    const commonProps = {
      draggable: !preview && canEdit && tool === "select" && !spacePressed,
      onClick: () => {
        if (tool === "eraser") eraseElement(item.id);
        else if (tool === "select") setSelectedId(item.id);
      },
      onMouseEnter: () => {
        if (isErasing) eraseElement(item.id);
      },
      onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => {
        const nextX = e.target.x();
        const nextY = e.target.y();
        onChange(
          elements.map((el) => (el.id === item.id ? { ...el, x: nextX, y: nextY } : el)),
        );
      },
    };

    if (item.type === "pen") {
      return (
        <Line
          key={item.id}
          x={item.x}
          y={item.y}
          points={item.points}
          stroke={highlightColor ?? item.stroke}
          strokeWidth={item.strokeWidth}
          tension={0.4}
          lineCap="round"
          lineJoin="round"
          hitStrokeWidth={14}
          {...commonProps}
        />
      );
    }

    if (item.type === "shape") {
      if (item.shape === "rect") {
        const normX = item.width < 0 ? item.x + item.width : item.x;
        const normY = item.height < 0 ? item.y + item.height : item.y;
        const normW = Math.abs(item.width);
        const normH = Math.abs(item.height);
        return (
          <Rect
            key={item.id}
            ref={registerNode(item.id, preview)}
            x={normX}
            y={normY}
            width={normW}
            height={normH}
            cornerRadius={10}
            stroke={highlightColor ?? item.stroke}
            strokeWidth={item.strokeWidth}
            {...commonProps}
            onTransformEnd={(e) => {
              const node = e.target;
              const nextW = Math.max(12, normW * node.scaleX());
              const nextH = Math.max(12, normH * node.scaleY());
              const nextX = node.x();
              const nextY = node.y();
              node.scaleX(1);
              node.scaleY(1);
              onChange(
                elements.map((el) =>
                  el.id === item.id ? { ...el, x: nextX, y: nextY, width: nextW, height: nextH } : el,
                ),
              );
            }}
          />
        );
      }

      if (item.shape === "ellipse") {
        const normW = Math.abs(item.width);
        const normH = Math.abs(item.height);
        return (
          <Ellipse
            key={item.id}
            ref={registerNode(item.id, preview)}
            x={item.x + item.width / 2}
            y={item.y + item.height / 2}
            radiusX={normW / 2}
            radiusY={normH / 2}
            stroke={highlightColor ?? item.stroke}
            strokeWidth={item.strokeWidth}
            {...commonProps}
            onDragEnd={(e) => {
              const nextX = e.target.x() - item.width / 2;
              const nextY = e.target.y() - item.height / 2;
              onChange(
                elements.map((el) => (el.id === item.id ? { ...el, x: nextX, y: nextY } : el)),
              );
            }}
            onTransformEnd={(e) => {
              const node = e.target;
              const nextW = Math.max(12, normW * node.scaleX());
              const nextH = Math.max(12, normH * node.scaleY());
              const nextX = node.x() - nextW / 2;
              const nextY = node.y() - nextH / 2;
              node.scaleX(1);
              node.scaleY(1);
              onChange(
                elements.map((el) =>
                  el.id === item.id ? { ...el, x: nextX, y: nextY, width: nextW, height: nextH } : el,
                ),
              );
            }}
          />
        );
      }

      if (item.shape === "line") {
        return (
          <Line
            key={item.id}
            x={item.x}
            y={item.y}
            points={[0, 0, item.width, item.height]}
            stroke={highlightColor ?? item.stroke}
            strokeWidth={item.strokeWidth}
            lineCap="round"
            hitStrokeWidth={14}
            {...commonProps}
          />
        );
      }

      return (
        <Arrow
          key={item.id}
          x={item.x}
          y={item.y}
          points={[0, 0, item.width, item.height]}
          stroke={highlightColor ?? item.stroke}
          fill={highlightColor ?? item.stroke}
          strokeWidth={item.strokeWidth}
          pointerLength={10}
          pointerWidth={8}
          hitStrokeWidth={14}
          {...commonProps}
        />
      );
    }

    if (item.type === "text") {
      return (
        <Text
          key={item.id}
          ref={registerNode(item.id, preview)}
          x={item.x}
          y={item.y}
          text={item.text}
          fill={highlightColor ?? item.color}
          fontFamily="Instrument Sans, sans-serif"
          fontSize={item.fontSize}
          onDblClick={() => {
            if (!canEdit) return;
            onPresenceChange({ activity: "Typing text" });
            setTextDraft({
              id: item.id,
              kind: "text",
              x: item.x,
              y: item.y,
              value: item.text,
              tint: "yellow",
            });
          }}
          {...commonProps}
          onTransformEnd={(e) => {
            const node = e.target;
            const nextFontSize = Math.max(12, Math.round(item.fontSize * node.scaleY()));
            const nextX = node.x();
            const nextY = node.y();
            node.scaleX(1);
            node.scaleY(1);
            onChange(
              elements.map((el) =>
                el.id === item.id ? { ...el, x: nextX, y: nextY, fontSize: nextFontSize } : el,
              ),
            );
          }}
        />
      );
    }

    const palette = STICKY_TINTS[item.tint];
    return (
      <Group
        key={item.id}
        ref={registerNode(item.id, preview)}
        x={item.x}
        y={item.y}
        rotation={item.rotation}
        onDblClick={() => {
          if (!canEdit) return;
          onPresenceChange({ activity: "Editing a sticky note" });
          setTextDraft({
            id: item.id,
            kind: "sticky",
            x: item.x,
            y: item.y,
            value: item.text,
            tint: item.tint,
          });
        }}
        {...commonProps}
        onTransformEnd={(e) => {
          const node = e.target;
          const nextW = Math.max(140, Math.round(item.width * node.scaleX()));
          const nextH = Math.max(100, Math.round(item.height * node.scaleY()));
          const nextX = node.x();
          const nextY = node.y();
          node.scaleX(1);
          node.scaleY(1);
          onChange(
            elements.map((el) =>
              el.id === item.id ? { ...el, x: nextX, y: nextY, width: nextW, height: nextH } : el,
            ),
          );
        }}
      >
        <Rect
          width={item.width}
          height={item.height}
          cornerRadius={6}
          fill={palette.bg}
          stroke={highlightColor}
          strokeWidth={highlightColor ? 2 : 0}
          shadowColor="rgba(30, 27, 24, 0.14)"
          shadowBlur={14}
          shadowOffsetY={6}
        />
        <Text
          x={14}
          y={14}
          width={item.width - 28}
          height={item.height - 44}
          text={item.text}
          fill="#1E1B18"
          fontFamily="Caveat, cursive"
          fontSize={24}
          lineHeight={1.08}
        />
        <Text
          x={14}
          y={item.height - 24}
          width={item.width - 28}
          text={item.author}
          fill={palette.author}
          fontFamily="JetBrains Mono, monospace"
          fontSize={11}
        />
      </Group>
    );
  }

  const gridSpacing = 24 * scale;

  return (
    <div
      ref={wrapperRef}
      className="canvas-viewport"
      onPointerLeave={() => onCursorMove(null)}
      style={{
        cursor: spacePressed || !canEdit ? "grab" : tool === "select" ? "default" : "crosshair",
        backgroundImage: `radial-gradient(var(--grid-dot) ${Math.max(1, 1.2 * scale)}px, transparent ${Math.max(1, 1.2 * scale)}px)`,
        backgroundSize: `${gridSpacing}px ${gridSpacing}px`,
        backgroundPosition: `${stagePos.x}px ${stagePos.y}px`,
      }}
    >
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        x={stagePos.x}
        y={stagePos.y}
        scaleX={scale}
        scaleY={scale}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onClick={handleStageClick}
        onTap={handleStageClick}
        onWheel={handleWheel}
      >
        <Layer>
          {elements.map((el) => renderElement(el))}
          {drawing && renderElement(drawing, true)}
          <Transformer
            ref={transformerRef}
            rotateEnabled={false}
            borderStroke="#2459D6"
            anchorStroke="#2459D6"
            anchorFill="#FBF8F2"
            anchorSize={8}
            boundBoxFunc={(oldBox, newBox) =>
              newBox.width < 12 || newBox.height < 12 ? oldBox : newBox
            }
          />
        </Layer>
      </Stage>

      {textDraft && (
        <textarea
          ref={textareaRef}
          aria-label={textDraft.kind === "sticky" ? "Sticky note text" : "Canvas text"}
          className="editor-textarea"
          placeholder={textDraft.kind === "sticky" ? "Write a note..." : "Type text..."}
          value={textDraft.value}
          onChange={(e) => setTextDraft({ ...textDraft, value: e.target.value })}
          onBlur={commitTextDraft}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setTextDraft(null);
              onPresenceChange({ activity: idleActivity });
            }
            if (
              e.key === "Enter" &&
              (textDraft.kind === "text" ? !e.shiftKey : e.ctrlKey || e.metaKey)
            ) {
              e.preventDefault();
              commitTextDraft();
            }
          }}
          style={{
            left: textDraft.x * scale + stagePos.x,
            top: textDraft.y * scale + stagePos.y,
            width: textDraft.kind === "sticky" ? 210 * scale : 220,
            height: textDraft.kind === "sticky" ? 130 * scale : 72,
            background:
              textDraft.kind === "sticky" ? STICKY_TINTS[textDraft.tint].bg : "var(--surface)",
            fontFamily: textDraft.kind === "sticky" ? "var(--font-hand)" : "var(--font-sans)",
            fontSize: textDraft.kind === "sticky" ? 24 : 16,
          }}
        />
      )}

      <div className="collab-cursors-layer" aria-hidden="true">
        {peers.map((peer) => {
          if (!peer.cursor) return null;
          const left = peer.cursor.x * scale + stagePos.x;
          const top = peer.cursor.y * scale + stagePos.y;
          const idle = now - peer.cursor.updatedAt > 4000;
          return (
            <div
              key={peer.clientId}
              className={`collab-cursor ${idle ? "collab-cursor--idle" : ""}`}
              style={{ transform: `translate(${left}px, ${top}px)` }}
            >
              <svg width="16" height="18" viewBox="0 0 16 18" fill="none">
                <path
                  d="M2 2L14 9.5L8 11L5.5 16.5L2 2Z"
                  fill={peer.color.bg}
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
              </svg>
              <div
                className="collab-cursor-tag"
                style={{ background: peer.color.bg, color: peer.color.fg }}
              >
                {peer.name}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
});