"use client";

import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import { Icon } from "@/components/icons";
import { createMapEngine, type LatLng, type MapEngine } from "@/components/shipping/mapEngines";

export type { LatLng };

const JAKARTA: LatLng = { latitude: -6.2088, longitude: 106.8456 };

/**
 * Optional map pin for the delivery address. Regular couriers do not need
 * it; instant couriers (Grab) quote and deliver by coordinates, so pinning
 * unlocks them for addresses near the store.
 *
 * The map itself is Google Maps when a key is passed in, Leaflet otherwise
 * (see mapEngines.ts). Both load on the client only.
 */
export function LocationPicker({
  value,
  onChange,
  googleMapsKey = null,
}: {
  value: LatLng | null;
  onChange: (value: LatLng | null) => void;
  /** Google Maps browser key; without it the OpenStreetMap map is used. */
  googleMapsKey?: string | null;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<MapEngine | null>(null);
  const onChangeRef = useRef(onChange);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);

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
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        engineRef.current?.place(lat, lng);
        engineRef.current?.setView(lat, lng, 16);
        onChange({ latitude: round(lat), longitude: round(lng) });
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
