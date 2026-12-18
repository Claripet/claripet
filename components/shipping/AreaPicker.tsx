"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { errorText } from "@/lib/errorText";

export type Area = { id: string; label: string; postalCode?: string };

/**
 * Kecamatan search backed by Biteship maps (/api/shipping/areas).
 *
 * Shipping is quoted per area (kecamatan + kode pos), so the province/city
 * selects are not enough on their own; the customer picks their area here.
 * The input inherits the surrounding form's input styles.
 */
export function AreaPicker({
  value,
  onChange,
  cityHint,
  placeholder = "Ketik kecamatan atau kode pos, contoh: Beji",
}: {
  value: Area | null;
  onChange: (area: Area | null) => void;
  /** Results mentioning this city are listed first. */
  cityHint?: string;
  placeholder?: string;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Area[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const q = query.trim();
    // Under 3 letters nothing is fetched; the list is hidden by `showList`.
    if (q.length < 3) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setFetchError(null);
      try {
        const res = await fetch(`/api/shipping/areas?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
        const json = await res.json();
        if (!json.success) throw new Error(json.error || "Gagal mencari kecamatan");
        let list = json.data as Area[];
        const hint = cityHint?.replace(/^(kota|kabupaten|kab\.)\s+/i, "").trim().toLowerCase();
        if (hint) {
          list = [...list].sort(
            (a, b) => Number(b.label.toLowerCase().includes(hint)) - Number(a.label.toLowerCase().includes(hint)),
          );
        }
        setResults(list);
        setActive(list.length ? 0 : -1);
        setOpen(true);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setResults([]);
        setFetchError(errorText(err, "Gagal mencari kecamatan"));
        setOpen(true);
      } finally {
        setLoading(false);
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, cityHint]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const choose = (a: Area) => {
    onChange(a);
    setQuery("");
    setResults([]);
    setOpen(false);
  };

  if (value) {
    return (
      <div className="dp-selected">
        <Icon name="pin" size={16} />
        <span className="dp-selected-label">{value.label}</span>
        <button
          type="button"
          className="dp-change"
          onClick={(e) => {
            e.preventDefault();
            onChange(null);
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
        >
          Ubah
        </button>
      </div>
    );
  }

  const showList = open && query.trim().length >= 3 && !loading;

  return (
    <div className="dp" ref={boxRef}>
      <div className="dp-input-wrap">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          value={query}
          placeholder={placeholder}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => results.length > 0 && setOpen(true)}
          onKeyDown={(e) => {
            if (!showList || results.length === 0) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((i) => (i + 1) % results.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => (i - 1 + results.length) % results.length);
            } else if (e.key === "Enter" && active >= 0) {
              e.preventDefault();
              choose(results[active]);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        />
        {loading && query.trim().length >= 3 && <Icon name="loader" size={16} className="dp-spin" />}
      </div>

      {query.trim().length > 0 && query.trim().length < 3 && (
        <small className="dp-hint">Ketik minimal 3 huruf</small>
      )}

      {showList && (
        <ul className="dp-list" id={listId} role="listbox">
          {fetchError ? (
            <li className="dp-empty dp-error">{fetchError}</li>
          ) : results.length === 0 ? (
            <li className="dp-empty">Kecamatan tidak ditemukan. Coba ejaan lain atau kode pos.</li>
          ) : (
            results.map((a, i) => (
              <li
                key={a.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className={"dp-option" + (i === active ? " active" : "")}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(a);
                }}
                onMouseEnter={() => setActive(i)}
              >
                <Icon name="pin" size={14} />
                <span>{a.label}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
