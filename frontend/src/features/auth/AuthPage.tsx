import { FormEvent, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { BrandMark } from "../../components/BrandMark";
import { ApiError, authApi } from "../../lib/api";
import { useAuthStore } from "../../store/authStore";

interface AuthPageProps {
  mode: "login" | "register";
}

export function AuthPage({ mode }: AuthPageProps) {
  const isRegister = mode === "register";
  const navigate = useNavigate();
  const location = useLocation();
  const setSession = useAuthStore((state) => state.setSession);

  const rawFrom = (location.state as { from?: unknown } | null)?.from;
  const returnTo =
    typeof rawFrom === "string" && rawFrom.startsWith("/") && !rawFrom.startsWith("//")
      ? rawFrom
      : "/boards";

  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (isRegister) {
        await authApi.register({ email, password, display_name: displayName });
      }
      const tokens = await authApi.login({ email, password });
      useAuthStore.getState().setTokens(tokens);
      const user = await authApi.me();
      setSession(tokens, user);
      navigate(returnTo, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Could not reach the server. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ minHeight: "100%", display: "flex", flexDirection: "column" }}>
      <header className="topbar">
        <BrandMark to={isRegister ? "/register" : "/login"} />
      </header>

      <main
        className="dot-grid"
        style={{
          flex: 1,
          padding: "40px 20px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <section
          style={{
            width: "100%",
            maxWidth: 420,
            background: "var(--surface)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius-card)",
            padding: 28,
          }}
        >
          <h1
            style={{
              margin: "0 0 6px",
              fontFamily: "var(--font-display)",
              fontWeight: 400,
              fontSize: 46,
              lineHeight: 1.05,
              letterSpacing: "-0.015em",
            }}
          >
            {isRegister ? "Create account" : "Sign in"}
          </h1>
          <p style={{ margin: "0 0 24px", color: "var(--graphite)" }}>
            {isRegister
              ? "Set up your account to open and share boards."
              : "Pick up where you left off on your boards."}
          </p>

          <form
            onSubmit={handleSubmit}
            style={{ display: "flex", flexDirection: "column", gap: 16 }}
          >
            {isRegister && (
              <div className="field">
                <label className="field-label" htmlFor="display-name">
                  Display name
                </label>
                <input
                  id="display-name"
                  className="input"
                  type="text"
                  autoComplete="name"
                  required
                  maxLength={100}
                  placeholder="John Doe"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
            )}

            <div className="field">
              <label className="field-label" htmlFor="email">
                Email
              </label>
              <input
                id="email"
                className="input"
                type="email"
                autoComplete="email"
                required
                placeholder="john@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="password">
                Password
              </label>
              <input
                id="password"
                className="input"
                type="password"
                autoComplete={isRegister ? "new-password" : "current-password"}
                required
                minLength={isRegister ? 8 : 1}
                maxLength={128}
                placeholder={isRegister ? "At least 8 characters" : "Enter your password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            {error && (
              <div className="form-error" role="alert">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 20 20"
                  fill="none"
                  aria-hidden="true"
                  style={{ flexShrink: 0, marginTop: 1, color: "var(--signal)" }}
                >
                  <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.8" />
                  <path
                    d="M10 6V10.5M10 13.5H10.01"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                </svg>
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
              style={{ marginTop: 4 }}
            >
              {submitting
                ? isRegister
                  ? "Creating account..."
                  : "Signing in..."
                : isRegister
                  ? "Create account"
                  : "Sign in"}
            </button>
          </form>

          <p style={{ margin: "20px 0 0", color: "var(--muted)", fontSize: 13 }}>
            {isRegister ? "Already have an account? " : "Need an account? "}
            <Link
              to={isRegister ? "/login" : "/register"}
              state={location.state}
              style={{ color: "var(--ink)", fontWeight: 500 }}
            >
              {isRegister ? "Sign in" : "Create one"}
            </Link>
          </p>
        </section>
      </main>
    </div>
  );
}