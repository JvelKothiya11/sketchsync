import { useEffect, useState } from "react";

const API_URL = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000";

type ApiStatus = "checking" | "connected" | "offline";

export function App() {
  const [apiStatus, setApiStatus] = useState<ApiStatus>("checking");

  useEffect(() => {
    let active = true;
    fetch(`${API_URL}/health`)
      .then((res) => {
        if (!res.ok) throw new Error("Health check failed");
        return res.json();
      })
      .then(() => {
        if (active) setApiStatus("connected");
      })
      .catch(() => {
        if (active) setApiStatus("offline");
      });
    return () => {
      active = false;
    };
  }, []);

  const statusText =
    apiStatus === "checking"
      ? "Checking API..."
      : apiStatus === "connected"
        ? "API connected"
        : "API offline";

  return (
    <div style={{ minHeight: "100%", display: "flex", flexDirection: "column" }}>
      <header
        style={{
          height: 56,
          background: "var(--surface)",
          borderBottom: "1px solid var(--line)",
          padding: "0 20px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 20,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <svg
            width="30"
            height="30"
            viewBox="0 0 30 30"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M4 21C8 11 12 22 17 13C20 8 23 11 25 14"
              stroke="var(--ink)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="26" cy="14" r="2.5" fill="var(--signal)" />
          </svg>
          <span
            style={{
              fontFamily: "var(--font-display)",
              fontSize: 26,
              letterSpacing: "-0.01em",
            }}
          >
            SketchSync
          </span>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontFamily: "var(--font-mono)",
            fontSize: 12,
            color: apiStatus === "offline" ? "var(--graphite)" : "var(--muted)",
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              background:
                apiStatus === "connected" ? "var(--pine)" : "var(--faint)",
            }}
          />
          <span>{statusText}</span>
        </div>
      </header>

      <main
        className="dot-grid"
        style={{
          flex: 1,
          padding: "40px 48px",
          display: "flex",
          alignItems: "flex-start",
        }}
      >
        <section
          style={{
            background: "var(--surface)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius-card)",
            padding: 24,
            maxWidth: 520,
          }}
        >
          <p
            style={{
              margin: "0 0 8px",
              fontFamily: "var(--font-mono)",
              fontSize: 11,
              textTransform: "uppercase",
              letterSpacing: "0.08em",
              color: "var(--muted)",
            }}
          >
            Drafting table ready
          </p>
          <h1
            style={{
              margin: "0 0 10px",
              fontFamily: "var(--font-display)",
              fontWeight: 400,
              fontSize: 46,
              lineHeight: 1.05,
              letterSpacing: "-0.015em",
            }}
          >
            Paper and ink
          </h1>
          <p style={{ margin: 0, color: "var(--graphite)" }}>
            Design tokens, Google Fonts, and backend CORS are wired up. Next we build sign in,
            registration, and the boards library.
          </p>
        </section>
      </main>
    </div>
  );
}