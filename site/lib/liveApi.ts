/** Optional live bridge when a real `kakuin ui` Rust server runs on the same origin. */

export interface LiveProbe {
  connected: boolean;
  runs: string[];
  activeRun: string | null;
}

export async function probeLiveServer(): Promise<LiveProbe> {
  if (typeof window === "undefined") return { connected: false, runs: [], activeRun: null };
  // Only probe when running on loopback (e.g. `kakuin ui`) and not on standalone dev port 3001
  const host = window.location.hostname;
  const isLoopback = host === "127.0.0.1" || host === "localhost";
  if (!isLoopback || window.location.port === "3001") {
    return { connected: false, runs: [], activeRun: null };
  }
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 900);
    const res = await fetch("/api/state", { cache: "no-store", signal: ctrl.signal });
    window.clearTimeout(timer);
    if (!res.ok) return { connected: false, runs: [], activeRun: null };
    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("application/json")) return { connected: false, runs: [], activeRun: null };
    const data = await res.json();
    return {
      connected: true,
      runs: Array.isArray(data?.runs) ? data.runs : [],
      activeRun: typeof data?.run === "string" ? data.run : null,
    };
  } catch {
    return { connected: false, runs: [], activeRun: null };
  }
}

export async function sendLiveDirective(role: string, text: string): Promise<boolean> {
  try {
    const res = await fetch("/api/message", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Kakuin-UI": "1",
      },
      body: JSON.stringify({ role, text, kind: "directive" }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
