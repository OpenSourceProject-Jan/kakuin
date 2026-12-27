"use client";

export interface AgentSpriteProps {
  roleId: string;
  alt: string;
  size: "sm" | "md" | "lg";
  speed?: "calm" | "normal" | "fast";
  phaseIndex?: number;
}

/** Plays an 8-frame Blender-rendered transparent WebP voxel sprite sheet via GPU steps(8, end). */
export default function AgentSprite({
  roleId,
  alt,
  size,
  speed = "calm",
  phaseIndex = 0,
}: AgentSpriteProps) {
  const delayMs = phaseIndex ? -(phaseIndex % 8) * 140 : 0;
  return (
    <span className={`agent-sprite-viewport ${size}`}>
      <img
        src={`/avatars/${roleId}.webp`}
        alt={alt}
        draggable={false}
        className={`agent-sprite-strip speed-${speed}`}
        style={delayMs ? { animationDelay: `${delayMs}ms` } : undefined}
      />
    </span>
  );
}
