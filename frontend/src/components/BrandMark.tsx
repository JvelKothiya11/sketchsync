import { Link } from "react-router-dom";

export function BrandMark({ to = "/" }: { to?: string }) {
  return (
    <Link to={to} className="brand-link">
      <svg width="30" height="30" viewBox="0 0 30 30" fill="none" aria-hidden="true">
        <path
          d="M4 21C8 11 12 22 17 13C20 8 23 11 25 14"
          stroke="var(--ink)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="26" cy="14" r="2.5" fill="var(--signal)" />
      </svg>
      <span className="brand-wordmark">SketchSync</span>
    </Link>
  );
}