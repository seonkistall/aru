"use client";

import { useEffect, useRef, useState } from "react";
import { LANGS, useLang, type Lang } from "../../lib/i18n";
import { CheckIcon } from "./brand";

/** Language picker. Languages are named in their own script and carry no flag: a language
 *  is not a country, and Chinese and Arabic readers come from many. */
export function LanguageSwitcher({ onPick }: { onPick?: (code: Lang) => void }) {
  const { saved, setLang } = useLang();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const options = [...(ref.current?.querySelectorAll<HTMLElement>("[role=option]") ?? [])];
        const at = options.indexOf(document.activeElement as HTMLElement);
        const to = e.key === "ArrowDown" ? at + 1 : at < 0 ? options.length - 1 : at - 1;
        e.preventDefault();
        options[Math.max(0, Math.min(options.length - 1, to))]?.focus();
        return;
      }
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const current = LANGS.find((l) => l.code === saved) ?? LANGS[0];
  const pick = (code: Lang) => {
    setLang(code);
    setOpen(false);
    onPick?.(code);
  };

  return (
    <div
      ref={ref}
      style={{ position: "relative" }}
      onBlur={(e) => {
        // Tab past the last language closes the list it would otherwise leave open.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button ref={buttonRef} type="button" aria-label="Language" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="lang-button">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <circle cx="12" cy="12" r="8.6" />
          <path d="M3.4 12h17.2M12 3.4c5 5.2 5 12 0 17.2M12 3.4c-5 5.2-5 12 0 17.2" />
        </svg>
        {current.label}
      </button>
      {open && (
        <div role="listbox" aria-label="Language" className="lang-list">
          {LANGS.map((l) => (
            <button key={l.code} type="button" role="option" aria-selected={l.code === saved} onClick={() => pick(l.code)}>
              <span>{l.label}</span>
              {l.code === saved && <CheckIcon size={18} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
