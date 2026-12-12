function pickVariant(boardId: string): number {
  let hash = 0;
  for (let i = 0; i < boardId.length; i += 1) {
    hash = (hash * 31 + boardId.charCodeAt(i)) >>> 0;
  }
  return hash % 4;
}

export function BoardSketchPreview({ boardId }: { boardId: string }) {
  const variant = pickVariant(boardId);

  if (variant === 0) {
    return (
      <svg viewBox="0 0 280 150" width="100%" height="100%" aria-hidden="true">
        <rect
          x="36"
          y="22"
          width="88"
          height="106"
          rx="10"
          fill="var(--surface)"
          stroke="var(--ink)"
          strokeWidth="1.8"
        />
        <line x1="50" y1="42" x2="108" y2="42" stroke="var(--faint)" strokeWidth="2" />
        <line x1="50" y1="54" x2="96" y2="54" stroke="var(--faint)" strokeWidth="2" />
        <rect x="50" y="68" width="60" height="32" rx="4" fill="var(--sunken)" />
        <rect
          x="148"
          y="30"
          width="74"
          height="54"
          rx="4"
          fill="var(--sticky-yellow)"
          transform="rotate(-2 185 57)"
        />
        <rect
          x="162"
          y="78"
          width="74"
          height="52"
          rx="4"
          fill="var(--sticky-blue)"
          transform="rotate(2 199 104)"
        />
      </svg>
    );
  }

  if (variant === 1) {
    return (
      <svg viewBox="0 0 280 150" width="100%" height="100%" aria-hidden="true">
        <rect
          x="26"
          y="50"
          width="62"
          height="44"
          rx="8"
          fill="var(--surface)"
          stroke="var(--ink)"
          strokeWidth="1.8"
        />
        <rect
          x="112"
          y="26"
          width="64"
          height="42"
          rx="8"
          fill="var(--surface)"
          stroke="var(--ink)"
          strokeWidth="1.8"
        />
        <rect
          x="196"
          y="76"
          width="60"
          height="42"
          rx="8"
          fill="var(--surface)"
          stroke="var(--ink)"
          strokeWidth="1.8"
        />
        <path
          d="M88 72C100 72 98 47 110 47"
          fill="none"
          stroke="var(--ink)"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path
          d="M176 47C188 47 182 97 194 97"
          fill="none"
          stroke="var(--ink)"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (variant === 2) {
    return (
      <svg viewBox="0 0 280 150" width="100%" height="100%" aria-hidden="true">
        <circle
          cx="114"
          cy="74"
          r="34"
          fill="none"
          stroke="var(--ink)"
          strokeWidth="1.8"
        />
        <circle
          cx="154"
          cy="74"
          r="34"
          fill="none"
          stroke="var(--graphite)"
          strokeWidth="1.8"
          strokeDasharray="4 4"
        />
        <path
          d="M52 116C88 100 170 124 226 108"
          fill="none"
          stroke="var(--faint)"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 280 150" width="100%" height="100%" aria-hidden="true">
      <rect x="44" y="26" width="58" height="44" rx="4" fill="var(--sticky-green)" />
      <rect
        x="112"
        y="24"
        width="58"
        height="44"
        rx="4"
        fill="var(--sticky-yellow)"
        transform="rotate(1.5 141 46)"
      />
      <rect x="180" y="28" width="58" height="44" rx="4" fill="var(--sticky-peach)" />
      <rect
        x="78"
        y="82"
        width="58"
        height="44"
        rx="4"
        fill="var(--sticky-blue)"
        transform="rotate(-1.5 107 104)"
      />
      <rect x="148" y="80" width="58" height="44" rx="4" fill="var(--sticky-green)" />
    </svg>
  );
}