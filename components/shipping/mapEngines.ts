/**
 * The two maps LocationPicker can draw on. Google Maps is used when a
 * browser key is passed in (the checkout page reads GOOGLE_MAPS_API_KEY on
 * the server); otherwise the Leaflet + OpenStreetMap map stays, so checkout
 * never loses its map while the Google key is being set up.
 *
 * Both engines expose the same small surface: move the pin, centre the view,
 * remove the pin, tear down.
 */

export type LatLng = { latitude: number; longitude: number };

export type MapEngine = {
  /** Put the pin at a point (creating it on first use). */
  place(lat: number, lng: number): void;
  /** Centre the map on a point at a zoom level. */
  setView(lat: number, lng: number, zoom: number): void;
  /** Remove the pin. */
  clear(): void;
  destroy(): void;
};

export type EngineOptions = {
  /** Google Maps browser key, or null for the OpenStreetMap fallback. */
  googleKey: string | null;
  box: HTMLDivElement;
  start: LatLng;
  zoom: number;
  /** A click on the map or the end of a pin drag. */
  onPick: (lat: number, lng: number) => void;
};

// Advanced markers need a map ID. DEMO_MAP_ID works without any setup; a map
// ID made in the Cloud console (Map Management) can replace it.
const GOOGLE_MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID?.trim() || "DEMO_MAP_ID";

export function createMapEngine(opts: EngineOptions): Promise<MapEngine> {
  return opts.googleKey ? createGoogleEngine(opts.googleKey, opts) : createLeafletEngine(opts);
}

/**
 * Each engine draws into its own child of the box, so a map torn down late
 * (React mounts effects twice in development) never wipes its successor.
 */
function mapLayer(box: HTMLDivElement) {
  const el = document.createElement("div");
  el.style.width = "100%";
  el.style.height = "100%";
  box.appendChild(el);
  return el;
}

/** The teardrop pin, styled by .lp-pin in globals.css. */
function pinElement() {
  const el = document.createElement("div");
  el.className = "lp-pin";
  el.appendChild(document.createElement("span"));
  return el;
}

// ---------------------------------------------------------------------------
// Google Maps
// ---------------------------------------------------------------------------

let googleLoader: Promise<void> | null = null;

/** Load the Maps JavaScript API once per page. */
function loadGoogleMaps(key: string): Promise<void> {
  const loaded = (window as { google?: { maps?: { importLibrary?: unknown } } }).google?.maps?.importLibrary;
  if (typeof loaded === "function") return Promise.resolve();
  if (!googleLoader) {
    googleLoader = new Promise<void>((resolve, reject) => {
      const callback = "__claripetGoogleMapsReady";
      (window as unknown as Record<string, () => void>)[callback] = () => resolve();
      const params = new URLSearchParams({
        key,
        v: "weekly",
        loading: "async",
        language: "id",
        region: "ID",
        callback,
      });
      const script = document.createElement("script");
      script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
      script.async = true;
      script.onerror = () => {
        googleLoader = null;
        script.remove();
        reject(new Error("Google Maps gagal dimuat"));
      };
      document.head.appendChild(script);
    });
  }
  return googleLoader;
}

async function createGoogleEngine(key: string, { box, start, zoom, onPick }: EngineOptions): Promise<MapEngine> {
  await loadGoogleMaps(key);
  const { Map } = (await google.maps.importLibrary("maps")) as google.maps.MapsLibrary;
  const { AdvancedMarkerElement } = (await google.maps.importLibrary("marker")) as google.maps.MarkerLibrary;

  const layer = mapLayer(box);
  const map = new Map(layer, {
    center: { lat: start.latitude, lng: start.longitude },
    zoom,
    mapId: GOOGLE_MAP_ID,
    // Page scroll keeps working; zooming the map needs Ctrl/two fingers.
    gestureHandling: "cooperative",
    clickableIcons: false,
    streetViewControl: false,
    mapTypeControl: false,
    fullscreenControl: false,
  });

  let marker: google.maps.marker.AdvancedMarkerElement | null = null;

  const engine: MapEngine = {
    place(lat, lng) {
      if (marker) {
        marker.position = { lat, lng };
        return;
      }
      const created = new AdvancedMarkerElement({
        map,
        position: { lat, lng },
        content: pinElement(),
        gmpDraggable: true,
        title: "Lokasi pengiriman",
      });
      created.addListener("dragend", () => {
        if (!created.position) return;
        // position may be a LatLng, a literal or a LatLngAltitude; normalise it.
        const p = new google.maps.LatLng(created.position as google.maps.LatLngLiteral);
        onPick(p.lat(), p.lng());
      });
      marker = created;
    },
    setView(lat, lng, z) {
      map.setCenter({ lat, lng });
      map.setZoom(z);
    },
    clear() {
      if (marker) marker.map = null;
      marker = null;
    },
    destroy() {
      clickListener.remove();
      engine.clear();
      layer.remove();
    },
  };

  const clickListener = map.addListener("click", (e: google.maps.MapMouseEvent) => {
    if (!e.latLng) return;
    engine.place(e.latLng.lat(), e.latLng.lng());
    onPick(e.latLng.lat(), e.latLng.lng());
  });

  return engine;
}

// ---------------------------------------------------------------------------
// Leaflet + OpenStreetMap (fallback while no Google key is configured)
// ---------------------------------------------------------------------------

async function createLeafletEngine({ box, start, zoom, onPick }: EngineOptions): Promise<MapEngine> {
  // Leaflet touches `window` at module load, so it is imported on the client only.
  const L = (await import("leaflet")).default;

  const layer = mapLayer(box);
  const map = L.map(layer, { scrollWheelZoom: false }).setView([start.latitude, start.longitude], zoom);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  const icon = L.divIcon({ className: "lp-pin", html: "<span></span>", iconSize: [28, 28], iconAnchor: [14, 28] });
  let marker: import("leaflet").Marker | null = null;

  const engine: MapEngine = {
    place(lat, lng) {
      if (marker) {
        marker.setLatLng([lat, lng]);
        return;
      }
      const created = L.marker([lat, lng], { icon, draggable: true }).addTo(map);
      created.on("dragend", () => {
        const p = created.getLatLng();
        onPick(p.lat, p.lng);
      });
      marker = created;
    },
    setView(lat, lng, z) {
      map.setView([lat, lng], z);
    },
    clear() {
      marker?.remove();
      marker = null;
    },
    destroy() {
      map.remove();
      layer.remove();
      marker = null;
    },
  };

  map.on("click", (e) => {
    engine.place(e.latlng.lat, e.latlng.lng);
    onPick(e.latlng.lat, e.latlng.lng);
  });

  return engine;
}
