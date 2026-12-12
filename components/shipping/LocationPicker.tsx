"use client";

import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import { Icon } from "@/components/icons";
import { createMapEngine, type LatLng, type MapEngine } from "@/components/shipping/mapEngines";
import { coordsFromMapText, firstUrl, isShortMapLink } from "@/lib/mapLinks";

export type { LatLng };

const JAKARTA: LatLng = { latitude: -6.2088, longitude: 106.8456 };

/**
 * Optional map pin for the delivery address. Regular couriers do not need
 * it; instant couriers (Grab) quote and deliver by coordinates, so pinning
 * unlocks them for addresses near the store.
 *
 * The map itself is OpenFreeMap (MapLibre), or Google Maps when a key is
 * passed in (see mapEngines.ts). Both load on the client only. Customers can
 * also paste a Google Maps share link or "lat, lng" instead of clicking.
 */
export function LocationPicker({
  value,
  onChange,
  googleMapsKey = null,
}: {
  value: LatLng | null;
  onChange: (value: LatLng | null) => void;
  /** Google Maps browser key; without it the OpenFreeMap map is used. */
  googleMapsKey?: string | null;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<MapEngine | null>(null);
  const onChangeRef = useRef(onChange);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    let cancelled = false;
    let engine: MapEngine | null = null;
    if (!boxRef.current) return;

    createMapEngine({
      googleKey: googleMapsKey,
      box: boxRef.current,
      start: value ?? JAKARTA,
      zoom: value ? 16 : 11,
      onPick: (lat, lng) => onChangeRef.current({ latitude: round(lat), longitude: round(lng) }),
    })
      .then((created) => {
        if (cancelled) {
          created.destroy();
          return;
        }
        engine = created;
        engineRef.current = created;
        if (value) created.place(value.latitude, value.longitude);
      })
      .catch(() => {
        if (!cancelled) setMapError("Peta gagal dimuat. Muat ulang halaman, atau lanjutkan tanpa titik lokasi.");
      });

    return () => {
      cancelled = true;
      engine?.destroy();
      engineRef.current = null;
    };
    // The map is created once; later value changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Clearing the pin from outside removes the marker.
  useEffect(() => {
    if (!value) engineRef.current?.clear();
  }, [value]);

  const pinAt = (lat: number, lng: number) => {
    engineRef.current?.place(lat, lng);
    engineRef.current?.setView(lat, lng, 17);
    onChange({ latitude: round(lat), longitude: round(lng) });
  };

  const applyMapLink = async () => {
    const text = link.trim();
    if (!text || linkBusy) return;
    setLinkError(null);
    // Full links and bare coordinates are read right here; short
    // maps.app.goo.gl links need the server to follow their redirect.
    const local = coordsFromMapText(text);
    if (local) {
      pinAt(local.latitude, local.longitude);
      setLink("");
      return;
    }
    const url = firstUrl(text);
    if (!url || !isShortMapLink(url)) {
      setLinkError("Titik lokasi tidak ditemukan. Tempel link dari tombol Bagikan di Google Maps, atau klik titik di peta.");
      return;
    }
    setLinkBusy(true);
    try {
      const res = await fetch("/api/shipping/map-link", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const json = await res.json().catch(() => null);
      const data = json?.data as LatLng | undefined;
      if (!res.ok || !data) {
        setLinkError(json?.error || "Titik lokasi tidak ditemukan di link ini.");
        return;
      }
      pinAt(data.latitude, data.longitude);
      setLink("");
    } catch {
      setLinkError("Link tidak bisa dibaca. Periksa koneksi lalu coba lagi.");
    } finally {
      setLinkBusy(false);
    }
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setGeoError("Browser ini tidak mendukung lokasi otomatis. Klik titik di peta saja.");
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        pinAt(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        setLocating(false);
        setGeoError("Lokasi tidak bisa diambil. Izinkan akses lokasi, atau klik titik di peta.");
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <div className="lp">
      <div className="lp-toolbar">
        <button type="button" className="lp-btn" onClick={useMyLocation} disabled={locating}>
          <Icon name={locating ? "loader" : "pin"} size={15} className={locating ? "cm-spin" : undefined} />
          {locating ? "Mencari lokasi..." : "Gunakan lokasi saya"}
        </button>
        {value && (
          <button type="button" className="lp-btn lp-btn-ghost" onClick={() => onChange(null)}>
            Hapus titik
          </button>
        )}
      </div>
      <div className="lp-link">
        <input
          type="text"
          inputMode="url"
          className="lp-link-input"
          placeholder="Atau tempel link Google Maps / koordinat"
          aria-label="Link Google Maps atau koordinat lokasi"
          value={link}
          onChange={(e) => {
            setLink(e.target.value);
            setLinkError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void applyMapLink();
            }
          }}
        />
        <button type="button" className="lp-btn lp-btn-ghost" onClick={() => void applyMapLink()} disabled={!link.trim() || linkBusy}>
          {linkBusy ? "Membaca..." : "Pakai"}
        </button>
      </div>
      {linkError && <small className="lp-error">{linkError}</small>}
      <div ref={boxRef} className="lp-map" role="application" aria-label="Peta lokasi pengiriman" />
      <small className={"lp-status" + (value ? " set" : "")}>
        {value
          ? "Titik lokasi tersimpan. Geser pin kalau kurang tepat."
          : "Klik peta untuk menandai lokasi rumahmu."}
      </small>
      {mapError && <small className="lp-error">{mapError}</small>}
      {geoError && <small className="lp-error">{geoError}</small>}
    </div>
  );
}

function round(n: number) {
  return Math.round(n * 1e6) / 1e6;
}
