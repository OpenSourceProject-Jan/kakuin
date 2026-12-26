"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
  badge?: string;
  badgeTone?: "ok" | "veto" | "warn" | "neutral";
  dotColor?: string;
}

interface KakuinSelectProps {
  id?: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  variant?: "light" | "dark";
  size?: "sm" | "md";
  ariaLabel?: string;
  fullWidth?: boolean;
}

interface MenuCoords {
  top: number;
  left: number;
  minWidth: number;
  maxHeight: number;
  openUp: boolean;
}

/**
 * Accessible frosted-glass custom dropdown rendered in a document.body portal
 * (`position: fixed`) so it is NEVER clipped by overflow containers or cards.
 */
export function KakuinSelect({
  id,
  value,
  options,
  onChange,
  variant = "light",
  size = "md",
  ariaLabel,
  fullWidth = false,
}: KakuinSelectProps) {
  const autoId = useId();
  const listboxId = `${autoId}-listbox`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const [activeIdx, setActiveIdx] = useState(() =>
    Math.max(0, options.findIndex((o) => o.value === value)),
  );

  const selected = options.find((o) => o.value === value) ?? options[0];

  const updateCoords = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const estHeight = Math.min(280, options.length * 42 + 12);
    const spaceBelow = vh - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const openUp = spaceBelow < Math.min(estHeight, 180) && spaceAbove > spaceBelow;
    const minWidth = Math.max(rect.width, 168);
    const maxWidth = Math.min(340, vw - 20);
    const left = Math.max(10, Math.min(rect.left, vw - Math.min(minWidth, maxWidth) - 10));

    setCoords({
      top: openUp ? rect.top - 6 : rect.bottom + 6,
      left,
      minWidth: Math.min(minWidth, maxWidth),
      maxHeight: Math.max(120, Math.min(280, openUp ? spaceAbove : spaceBelow)),
      openUp,
    });
  }, [options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updateCoords();
    setActiveIdx(Math.max(0, options.findIndex((o) => o.value === value)));
  }, [open, value, options, updateCoords]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onMove = () => updateCoords();
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, updateCoords]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) setOpen(true);
      else setActiveIdx((i) => (i + 1) % options.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) setOpen(true);
      else setActiveIdx((i) => (i - 1 + options.length) % options.length);
    } else if (e.key === "Home" && open) {
      e.preventDefault();
      setActiveIdx(0);
    } else if (e.key === "End" && open) {
      e.preventDefault();
      setActiveIdx(options.length - 1);
    } else if ((e.key === "Enter" || e.key === " ") && open) {
      e.preventDefault();
      const opt = options[activeIdx];
      if (opt) onChange(opt.value);
      setOpen(false);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setOpen(true);
    }
  };

  const menuEl =
    open && coords && typeof document !== "undefined"
      ? createPortal(
          <ul
            ref={menuRef}
            id={listboxId}
            role="listbox"
            className={`k-select-menu portal ${variant}${coords.openUp ? " open-up" : ""}`}
            style={{
              top: coords.top,
              left: coords.left,
              minWidth: coords.minWidth,
              maxHeight: coords.maxHeight,
              transform: coords.openUp ? "translateY(-100%)" : undefined,
            }}
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isFocused = idx === activeIdx;
              return (
                <li
                  key={opt.value}
                  role="option"
                  aria-selected={isSelected}
                  className={`k-select-opt${isSelected ? " selected" : ""}${isFocused ? " focused" : ""}`}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                >
                  <span className="k-select-opt-main">
                    {opt.dotColor && (
                      <span
                        className="k-dot"
                        style={{ backgroundColor: opt.dotColor }}
                        aria-hidden="true"
                      />
                    )}
                    <span className="k-select-opt-text">
                      <span className="k-select-opt-label">{opt.label}</span>
                      {opt.hint && <span className="k-select-opt-hint">{opt.hint}</span>}
                    </span>
                  </span>
                  <span className="k-select-opt-right">
                    {opt.badge && (
                      <span className={`k-mini-badge ${opt.badgeTone ?? "neutral"}`}>
                        {opt.badge}
                      </span>
                    )}
                    {isSelected && (
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        aria-hidden="true"
                      >
                        <path d="M3 8.5l3.2 3.2L13 5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>,
          document.body,
        )
      : null;

  return (
    <div
      className={`k-select ${variant} ${size}${open ? " is-open" : ""}${fullWidth ? " full" : ""}`}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        className="k-select-trigger"
        onClick={() => setOpen((v) => !v)}
        onKeyDown={handleKeyDown}
      >
        <span className="k-select-val">
          {selected?.dotColor && (
            <span
              className="k-dot"
              style={{ backgroundColor: selected.dotColor }}
              aria-hidden="true"
            />
          )}
          <span className="k-select-label">{selected?.label}</span>
          {selected?.badge && (
            <span className={`k-mini-badge ${selected.badgeTone ?? "neutral"}`}>
              {selected.badge}
            </span>
          )}
        </span>
        <svg
          className="k-chevron"
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {menuEl}
    </div>
  );
}

interface KakuinSwitchProps {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  size?: "sm" | "md";
  tone?: "seal" | "green";
  dark?: boolean;
}

/** Tactile pill switch replacing raw native OS checkboxes */
export function KakuinSwitch({
  id,
  checked,
  onChange,
  label,
  size = "md",
  tone = "seal",
  dark = false,
}: KakuinSwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      className={`k-switch-wrap ${size}${dark ? " dark" : ""}`}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
    >
      <span className={`k-switch-track ${tone}${checked ? " on" : ""}`}>
        <span className="k-switch-thumb" />
      </span>
      {label && <span className="k-switch-label">{label}</span>}
    </button>
  );
}
