"use client";

import { useEffect, useState } from "react";
import type { IdeTargetId, SiteContent } from "@/lib/content/landing";

interface QuickstartModalProps {
  open: boolean;
  t: SiteContent;
  tornDarkUri: string;
  onClose: () => void;
}

export default function QuickstartModal({
  open,
  t,
  tornDarkUri,
  onClose,
}: QuickstartModalProps) {
  const [target, setTarget] = useState<IdeTargetId>("claude");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const copyCmd = (key: string, cmd: string) => {
    navigator.clipboard?.writeText(cmd).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1500);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`modal-box paper-dark${tornDarkUri ? "" : " fallback"}`}
        style={tornDarkUri ? { backgroundImage: `url("${tornDarkUri}")` } : undefined}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={t.modal.title}
      >
        <div className="modal-head">
          <div>
            <h3 className="modal-title">{t.modal.title}</h3>
            <p className="modal-sub">{t.modal.subtitle}</p>
          </div>
          <button type="button" className="btn sm btn-glass" onClick={onClose}>
            {t.modal.close}
          </button>
        </div>

        <div className="modal-tabs">
          {t.targets.items.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`btn sm ${target === item.id ? "btn-seal" : "btn-glass"}`}
              onClick={() => setTarget(item.id)}
            >
              {item.name}
            </button>
          ))}
        </div>

        <div
          style={{
            padding: "10px 12px",
            marginBottom: 14,
            background: "rgba(216,65,47,0.14)",
            border: "1px solid rgba(216,65,47,0.35)",
            fontSize: 12.5,
            color: "#ffd0c9",
          }}
        >
          <strong style={{ display: "block", marginBottom: 2 }}>{t.modal.invokeLabel}</strong>
          {t.modal.targetNotes[target]}
        </div>

        {t.modal.steps.map((step, i) => {
          const cmd =
            i === 1
              ? `cd your-project && kakuin init --ai ${target}`
              : step.cmd;
          return (
            <div key={step.label}>
              <div style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--dm)", marginBottom: 4 }}>
                {step.label}
              </div>
              <div className="modal-cmd-row">
                <code>{cmd}</code>
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => copyCmd(step.label, cmd)}
                >
                  {copiedKey === step.label ? t.modal.copied : t.modal.copy}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
