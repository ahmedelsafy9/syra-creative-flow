import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Search, Sparkles, X } from "lucide-react";
import type { LookOption } from "../data/source.ts";

/**
 * Choosing a look from SYRA Studio's style library: a search box and a grid of thumbnails. Thumbnails load only when
 * they scroll into view, and cards off screen aren't laid out, so a library of hundreds of looks stays smooth.
 */
export function LookPicker({ looks, value, onChoose, onClose }: { looks: LookOption[]; value: string; onChoose: (id: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);

  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return looks;
    return looks.filter((l) => {
      const text = `${l.name} ${l.note} ${l.id} ${l.keywords ?? ""}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [looks, query]);

  const choose = (id: string) => {
    onChoose(id);
    onClose();
  };

  return (
    <div className="scrim" onClick={onClose}>
      <div className="look-picker" role="dialog" aria-modal="true" aria-label="Choose a look" onClick={(e) => e.stopPropagation()}>
        <div className="lp-head">
          <h2>Choose a look</h2>
          <button type="button" className="btn quiet small" aria-label="Close" onClick={onClose}>
            <X />
          </button>
        </div>
        <label className="lp-search">
          <Search aria-hidden />
          <input
            ref={input}
            type="text"
            dir="auto"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && shown[0] && choose(shown[0].id)}
            placeholder={`Search ${looks.length} looks: flat, cinematic, kids, data…`}
            aria-label="Search looks"
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => (setQuery(""), input.current?.focus())}>
              <X />
            </button>
          )}
        </label>
        <div className="lp-grid" role="listbox" aria-label="Looks">
          {!query && (
            <button type="button" role="option" aria-selected={value === "auto"} className="lp-card auto" onClick={() => choose("auto")}>
              <span className="lp-thumb">
                <Sparkles />
              </span>
              <span className="t">Director chooses</span>
              <span className="d">From the style library, to fit the script</span>
              {value === "auto" && <Check className="lp-tick" />}
            </button>
          )}
          {shown.map((l) => (
            <button key={l.id} type="button" role="option" aria-selected={value === l.id} className="lp-card" onClick={() => choose(l.id)} title={l.note}>
              <span className="lp-thumb">
                <img src={l.thumbnailUrl} alt="" loading="lazy" decoding="async" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
              </span>
              <span className="t">{l.name}</span>
              <span className="d">{l.note}</span>
              {value === l.id && <Check className="lp-tick" />}
            </button>
          ))}
          {query && !shown.length && <p className="lp-empty">No look matches “{query}”. Try another word, or let the Director choose.</p>}
          {!looks.length && <p className="lp-empty">The style library shows here when SYRA Studio is open.</p>}
        </div>
      </div>
    </div>
  );
}
