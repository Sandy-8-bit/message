"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Option = { value: string; label: string; disabled?: boolean };
export function SourceDropdown({ label, value, options, onChange, disabled, hideLabel = false, placeholder = "Choose source", className = "", opensUp = false }: {
  label: string; value: string; options: Option[];
  onChange: (value: string) => void; disabled?: boolean; hideLabel?: boolean; placeholder?: string; className?: string; opensUp?: boolean;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const search = useRef({ text: "", time: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [overlay, setOverlay] = useState<{ target: HTMLElement; left: number; top?: number; bottom?: number; width: number; maxHeight: number }>();
  const selected = options.find((option) => option.value === value);
  const enabled = options.map((option, index) => option.disabled ? -1 : index).filter((index) => index >= 0);
  const position = useCallback(() => {
    const button = trigger.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 8;
    const above = rect.top - 8;
    const up = opensUp ? above >= 80 || above > below : below < 180 && above > below;
    const height = Math.max(0, Math.min(240, up ? above : below));
    const width = Math.min(Math.max(rect.width, 160), window.innerWidth - 16);
    setOverlay({ target: button.closest("dialog") || document.body, left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), ...(up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }), width, maxHeight: height });
  }, [opensUp]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", position);
    document.addEventListener("scroll", position, true);
    return () => { document.removeEventListener("pointerdown", outside); window.removeEventListener("resize", position); document.removeEventListener("scroll", position, true); };
  }, [open, position]);
  function begin() {
    const current = options.findIndex((option) => option.value === value && !option.disabled);
    setActive(current >= 0 ? current : (enabled[0] ?? -1));
    position(); setOpen(true);
  }
  function choose(index: number) {
    const option = options[index];
    if (option && !option.disabled) { onChange(option.value); setOpen(false); }
  }
  return <div className={`relative min-w-0 ${className}`} ref={root}>
    <span id={`${id}-label`} className={hideLabel ? "sr-only" : "block mb-1.5"}>{label}</span>
    <button ref={trigger} type="button" role="combobox" aria-labelledby={`${id}-label`} aria-expanded={open} aria-controls={`${id}-list`} aria-haspopup="listbox" aria-activedescendant={open && active >= 0 ? `${id}-option-${active}` : undefined} disabled={disabled} className="w-full h-10 rounded-lg border border-[#ccd7db] bg-white px-3 flex items-center justify-between gap-3 text-left text-sm font-normal hover:border-teal-600" onClick={() => open ? setOpen(false) : begin()} onKeyDown={(event) => {
      if (event.key === "Escape" && open) { event.preventDefault(); setOpen(false); return; }
      if (event.key === "Tab") { setOpen(false); return; }
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        if (!open) { begin(); return; }
        if (!enabled.length) return;
        const position = enabled.indexOf(active);
        const next = event.key === "Home" ? 0 : event.key === "End" ? enabled.length - 1 : event.key === "ArrowDown" ? Math.min(position + 1, enabled.length - 1) : Math.max(position - 1, 0);
        setActive(enabled[next]);
        document.getElementById(`${id}-option-${enabled[next]}`)?.scrollIntoView({ block: "nearest" });
      } else if ((event.key === "Enter" || event.key === " ") && open) { event.preventDefault(); choose(active); }
      else if (event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        const now = Date.now();
        const prefix = (now - search.current.time < 700 ? search.current.text : "") + event.key.toLocaleLowerCase();
        search.current = { text: prefix, time: now };
        const match = options.findIndex((option) => !option.disabled && option.label.toLocaleLowerCase().startsWith(prefix));
        if (match >= 0) {
          setActive(match);
          position(); setOpen(true);
          requestAnimationFrame(() => document.getElementById(`${id}-option-${match}`)?.scrollIntoView({ block: "nearest" }));
        }
      }
    }}>
      <span className="truncate">{selected?.label || placeholder}</span><span aria-hidden="true" className="text-brand">▾</span>
    </button>
    {open && overlay && createPortal(<ul ref={menu} id={`${id}-list`} role="listbox" aria-labelledby={`${id}-label`} style={{ position: "fixed", left: overlay.left, top: overlay.top, bottom: overlay.bottom, width: overlay.width, maxHeight: overlay.maxHeight }} className="z-[100] overflow-auto rounded-lg border border-line bg-white py-1 shadow-lg">
      {options.map((option, index) => <li key={option.value} id={`${id}-option-${index}`} role="option" aria-selected={option.value === value} aria-disabled={option.disabled || undefined} className={`px-3 py-2 text-sm font-normal ${option.disabled ? "text-slate-400 cursor-not-allowed" : "cursor-pointer"} ${index === active ? "bg-teal-50" : ""}`} onPointerMove={() => { if (!option.disabled) setActive(index); }} onClick={() => choose(index)}>{option.label}{option.value === value && <span aria-hidden="true" className="float-right text-brand">✓</span>}</li>)}
    </ul>, overlay.target)}
  </div>;
}
