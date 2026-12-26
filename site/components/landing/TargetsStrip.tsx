"use client";

import { useState } from "react";
import type { SiteContent } from "@/lib/content/landing";

interface TargetsStripProps {
  t: SiteContent;
  tornLightUri: string;
}

export default function TargetsStrip({ t, tornLightUri }: TargetsStripProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = (id: string, cmd: string) => {
    navigator.clipboard?.writeText(cmd).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
  };

  return (
    <section className="targets">
      <div className="wrap">
        <div className="targets-row" data-pxr="">
          {t.targets.items.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`target-card paper-washi${tornLightUri ? "" : " fallback"}`}
              style={tornLightUri ? { backgroundImage: `url("${tornLightUri}")` } : undefined}
              onClick={() => handleCopy(item.id, item.cmd)}
              title={`${item.cmd} — ${item.note}`}
            >
              <div className="target-face">
                <span className="target-name">{item.name}</span>
                <span className="target-trigger">{item.trigger}</span>
              </div>
              <div className="target-hover">
                <span className="target-hover-label">
                  {copiedId === item.id ? t.targets.copiedLabel : t.targets.hoverLabel}
                </span>
                <span className="target-hover-cmd">{item.cmd}</span>
              </div>
            </button>
          ))}
        </div>
        <p className="targets-caption" data-pxr="" style={{ ["--pd" as string]: "80ms" }}>
          {t.targets.caption}
        </p>
      </div>
    </section>
  );
}
