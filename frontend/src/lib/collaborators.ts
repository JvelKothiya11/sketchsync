export interface MarkerColor {
  bg: string;
  fg: string;
}

const MARKER_COLORS: MarkerColor[] = [
  { bg: "#2459D6", fg: "#FFFFFF" }, // cobalt
  { bg: "#187A55", fg: "#FFFFFF" }, // pine
  { bg: "#F0B429", fg: "#1E1B18" }, // ochre (ink text)
];

export function pickMarkerColor(seed: string): MarkerColor {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return MARKER_COLORS[hash % MARKER_COLORS.length];
}