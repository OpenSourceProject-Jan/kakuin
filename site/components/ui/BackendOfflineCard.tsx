"use client";

import type { Locale } from "@/lib/content/landing";
import { resolveApiBaseUrl } from "@/lib/kakuinApi";

interface BackendOfflineCardProps {
  locale: Locale;
  error?: string | null;
  onRetry: () => void;
}

/** Crisp offline empty-state replacing mockdata when the Rust backend is not running. */
export default function BackendOfflineCard({
  locale,
  error,
  onRetry,
}: BackendOfflineCardProps) {
  const apiUrl = resolveApiBaseUrl() || "same-origin";
  const isVi = locale === "vi";

  return (
    <div
      className="wb-card paper-dark fallback"
      style={{
        maxWidth: 680,
        margin: "24px auto",
        padding: 28,
        borderColor: "rgba(216, 65, 47, 0.45)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          marginBottom: 10,
        }}
      >
        <span className="hanko sm solid" aria-hidden="true">
          印
        </span>
        <span className="k-status-pill dark-veto">
          <span className="k-dot" style={{ backgroundColor: "#d8412f" }} />
          {isVi ? "BACKEND CHƯA KẾT NỐI" : "BACKEND OFFLINE"}
        </span>
      </div>

      <h2
        style={{
          margin: "0 0 8px",
          fontSize: 20,
          fontWeight: 500,
          color: "#fff",
        }}
      >
        {isVi
          ? "Chế độ MVP thật — không dùng mockdata"
          : "Live MVP mode — mockdata disabled"}
      </h2>
      <p
        style={{
          margin: "0 0 14px",
          fontSize: 13.5,
          lineHeight: 1.55,
          color: "#c8d2e0",
        }}
      >
        {isVi
          ? `Không thể kết nối tới Rust API (${apiUrl}). Hãy khởi động backend để đọc/ghi DB thật (.team/kakuin.db.json), chạy gate và đồng bộ SSE real-time.`
          : `Unable to reach the Rust API (${apiUrl}). Start the backend to persist real runs (.team/kakuin.db.json), execute real gates, and stream SSE events.`}
      </p>

      <pre className="json-pre" style={{ marginBottom: 16 }}>
        {`# Start Rust API + embedded UI on port 8765
cargo run -- ui --no-open

# Or with Docker Compose
docker compose up -d --build kakuin`}
      </pre>

      {error && (
        <div
          style={{
            fontFamily: "var(--mono)",
            fontSize: 11,
            color: "#ffb0a6",
            marginBottom: 14,
          }}
        >
          {error}
        </div>
      )}

      <button type="button" className="btn sm btn-seal" onClick={onRetry}>
        {isVi ? "Thử kết nối lại" : "Retry Connection"}
      </button>
    </div>
  );
}
