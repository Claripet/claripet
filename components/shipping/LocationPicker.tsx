"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, Marker } from "leaflet";
import "leaflet/dist/leaflet.css";
import { Icon } from "@/components/icons";

export type LatLng = { latitude: number; longitude: number };

const JAKARTA: [number, number] = [-6.2088, 106.8456];

/**
 * Optional map pin for the delivery address. Regular couriers do not need
 * it; instant couriers (Grab) quote and deliver by coordinates, so pinning
 * unlocks them for addresses near the store.
 *
 * Leaflet is imported inside the effect because it touches `window` at
 * module load and would break server rendering.
 */
export function LocationPicker({
  value,
  onChange,
}: {
  value: LatLng | null;
  onChange: (value: LatLng | null) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const placeRef = useRef<(lat: number, lng: number) => void>(() => {});
  const onChangeRef = useRef(onChange);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !boxRef.current || mapRef.current) return;

      const start: [number, number] = value ? [value.latitude, value.longitude] : JAKARTA;
      const map = L.map(boxRef.current, { scrollWheelZoom: false }).setView(start, value ? 16 : 11);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);

      const icon = L.divIcon({ className: "lp-pin", html: "<span></span>", iconSize: [28, 28], iconAnchor: [14, 28] });

      placeRef.current = (lat: number, lng: number) => {
        if (markerRef.current) {
          markerRef.current.setLatLng([lat, lng]);
        } else {
          markerRef.current = L.marker([lat, lng], { icon, draggable: true }).addTo(map);
          markerRef.current.on("dragend", () => {
            const p = markerRef.current!.getLatLng();
            onChangeRef.current({ latitude: round(p.lat), longitude: round(p.lng) });
          });
        }
      };

      if (value) placeRef.current(value.latitude, value.longitude);
      map.on("click", (e) => {
        placeRef.current(e.latlng.lat, e.latlng.lng);
        onChangeRef.current({ latitude: round(e.latlng.lat), longitude: round(e.latlng.lng) });
      });
      mapRef.current = map;
    })();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // The map is created once; later value changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Clearing the pin from outside removes the marker.
  useEffect(() => {
    if (!value && markerRef.current) {
      markerRef.current.remove();
      markerRef.current = null;
    }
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
        placeRef.current(lat, lng);
        mapRef.current?.setView([lat, lng], 16);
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
      {geoError && <small className="lp-error">{geoError}</small>}
    </div>
  );
}

function round(n: number) {
  return Math.round(n * 1e6) / 1e6;
}
