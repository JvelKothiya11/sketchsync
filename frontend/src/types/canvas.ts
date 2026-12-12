export type ToolType = "select" | "pen" | "shape" | "text" | "sticky" | "eraser";
export type ShapeKind = "rect" | "ellipse" | "line" | "arrow";
export type StickyTint = "yellow" | "blue" | "green" | "peach";

export const STROKE_COLORS = [
  { name: "Ink", hex: "#1E1B18" },
  { name: "Signal", hex: "#C93C14" },
  { name: "Cobalt", hex: "#2459D6" },
] as const;

export const STICKY_TINTS: Record<StickyTint, { bg: string; author: string }> = {
  yellow: { bg: "#F6DC7A", author: "#3B3210" },
  blue: { bg: "#BFD4F5", author: "#1B2F5C" },
  green: { bg: "#BFE3CF", author: "#123D2C" },
  peach: { bg: "#F4C7B8", author: "#5A2412" },
};

interface BaseElement {
  id: string;
  x: number;
  y: number;
  z?: number;
}

export interface PenElement extends BaseElement {
  type: "pen";
  points: number[];
  stroke: string;
  strokeWidth: number;
}

export interface ShapeElement extends BaseElement {
  type: "shape";
  shape: ShapeKind;
  width: number;
  height: number;
  stroke: string;
  strokeWidth: number;
}

export interface TextElement extends BaseElement {
  type: "text";
  text: string;
  color: string;
  fontSize: number;
}

export interface StickyElement extends BaseElement {
  type: "sticky";
  width: number;
  height: number;
  text: string;
  tint: StickyTint;
  author: string;
  rotation: number;
}

export type BoardElement = PenElement | ShapeElement | TextElement | StickyElement;