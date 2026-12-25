// Map in the tag editor (docs/places.md): click the map or drag the pin to set a single place's coordinates.
// render() rebuilds the page from strings, so the Leaflet map lives in one persistent element that is moved
// into the fresh [data-place-map] slot after every render instead of being created again.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

type Point = {lat: number; lng: number};
type Host = {el: HTMLDivElement; map: L.Map; marker: L.Marker | null; tagId: string; point: Point | null; pick: (p: Point) => void};
let host: Host | null = null, dragging = false;
const TAIPEI: Point = {lat: 25.0418, lng: 121.5435};
const pinIcon = L.divIcon({className: 'place-pin', iconSize: [30, 38], iconAnchor: [15, 37],
  html: '<svg width="30" height="38" viewBox="0 0 24 30" aria-hidden="true"><path d="M12 29s9-9.2 9-16a9 9 0 1 0-18 0c0 6.8 9 16 9 16z" fill="#d92d20" stroke="#fff" stroke-width="1.5"/><circle cx="12" cy="12.5" r="3.2" fill="#fff"/></svg>'});

export const placeMapBusy = () => dragging;

function setMarker(h: Host, point: Point | null) {
  if (!point) { h.marker?.remove(); h.marker = null; return; }
  if (!h.marker) {
    h.marker = L.marker([point.lat, point.lng], {icon: pinIcon, draggable: true, keyboard: false}).addTo(h.map);
    h.marker.on('dragstart', () => { dragging = true; });
    h.marker.on('dragend', () => { dragging = false; const at = h.marker!.getLatLng(); h.pick({lat: at.lat, lng: at.lng}); });
  } else h.marker.setLatLng([point.lat, point.lng]);
}

export function mountPlaceMap(root: HTMLElement, onPick: (tagId: string, point: Point) => void) {
  const slot = root.querySelector<HTMLElement>('[data-place-map]');
  if (!slot) { if (host && !dragging) { host.map.remove(); host = null; } return; }
  const tagId = slot.dataset.placeMap!, lat = Number(slot.dataset.lat), lng = Number(slot.dataset.lng);
  const point = slot.dataset.lat && Number.isFinite(lat) && Number.isFinite(lng) ? {lat, lng} : null;
  if (host?.tagId !== tagId) {
    host?.map.remove();
    const el = document.createElement('div'); el.className = 'place-map-canvas'; el.id = 'place-map-canvas';
    slot.appendChild(el);
    const center = point ?? TAIPEI;
    const map = L.map(el, {zoomControl: true, attributionControl: true}).setView([center.lat, center.lng], point ? 16 : 12);
    map.attributionControl.setPrefix(false);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin',
      attribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>'}).addTo(map);
    // Store the point rounded the way the editor saves it (6 decimals), so the next render does not read the
    // user's own pick as a change from elsewhere and re-zoom the map.
    const h: Host = {el, map, marker: null, tagId, point, pick: raw => { const p = {lat: Number(raw.lat.toFixed(6)), lng: Number(raw.lng.toFixed(6))}; h.point = p; setMarker(h, p); onPick(h.tagId, p); }};
    map.on('click', (e: L.LeafletMouseEvent) => h.pick({lat: e.latlng.lat, lng: e.latlng.lng}));
    setMarker(h, point);
    host = h;
  } else {
    slot.appendChild(host.el);
    host.map.invalidateSize();
    const moved = (point?.lat !== host.point?.lat) || (point?.lng !== host.point?.lng);
    if (moved) {
      // Changed elsewhere (address lookup, coordinates field, another device): follow it.
      const h = host, first = !h.point;
      h.point = point;
      setMarker(h, point);
      // A first point (e.g. from the address) zooms in; later ones keep the user's zoom and pan only if off screen.
      if (point && first) h.map.setView([point.lat, point.lng], Math.max(h.map.getZoom(), 16));
      else if (point && !h.map.getBounds().contains([point.lat, point.lng])) h.map.panTo([point.lat, point.lng]);
    }
  }
}
