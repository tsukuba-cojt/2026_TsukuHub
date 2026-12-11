import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { MapContainer, Marker, Polyline, Popup, TileLayer, ZoomControl, useMap, useMapEvent } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import mapPinIcon from "../../assets/utility/Map.svg";
import { CafeteriaCategoryBadge } from "./CafeteriaTags";
import type { Cafeteria } from "./mockCafeterias";
import "../../styles/life/Cafeteria.css";

const CAMPUS_BOUNDS = L.latLngBounds(
  [36.083, 140.095],
  [36.1165, 140.1125],
);
// 端の施設でもポップアップ全体が入る位置まで地図を移動できるようにする。
const PAN_BOUNDS = CAMPUS_BOUNDS.pad(2);

const MIN_ZOOM = 13;
const MAX_ZOOM = 18;
const FOCUS_ZOOM = 17;
const PIN_SIZE: [number, number] = [28, 42];
const SELECTED_PIN_SIZE: [number, number] = [38, 56];

type LocatedCafeteria = Cafeteria & { lat: number; lng: number };

const hasLocation = (cafeteria: Cafeteria): cafeteria is LocatedCafeteria =>
  cafeteria.lat !== undefined && cafeteria.lng !== undefined;

function groupByLocation(cafeterias: Cafeteria[]) {
  const groups = new Map<string, LocatedCafeteria[]>();
  cafeterias.filter(hasLocation).forEach((cafeteria) => {
    const key = `${cafeteria.lat},${cafeteria.lng}`;
    const group = groups.get(key);
    if (group) group.push(cafeteria);
    else groups.set(key, [cafeteria]);
  });
  return [...groups.entries()];
}

function createPinIcon(count: number, selected: boolean) {
  const [width, height] = selected ? SELECTED_PIN_SIZE : PIN_SIZE;
  const badge = count > 1 ? `<span class="cafeteriaMapPinCount">${count}</span>` : "";
  return L.divIcon({
    className: `cafeteriaMapPin${selected ? " isSelected" : ""}`,
    html: `<img src="${mapPinIcon}" alt="" width="${width}" height="${height}" />${badge}`,
    iconSize: [width, height],
    iconAnchor: [width / 2, height],
    popupAnchor: [0, -height],
  });
}

function MapResizeSync() {
  const map = useMap();
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

function MapSelectionSync({ selected }: { selected: Cafeteria | null }) {
  const map = useMap();
  const previousIdRef = useRef(selected?.id ?? null);
  useEffect(() => {
    const id = selected?.id ?? null;
    if (previousIdRef.current === id) return;
    previousIdRef.current = id;
    if (!selected || !hasLocation(selected)) return;
    const position = L.latLng(selected.lat, selected.lng);
    if (map.getZoom() >= FOCUS_ZOOM) map.panTo(position);
    else map.flyTo(position, FOCUS_ZOOM);
  }, [map, selected]);
  return null;
}

type CafeteriaPinProps = {
  position: L.LatLng;
  cafeterias: LocatedCafeteria[];
  selectedId: string | null;
  onSelect: (id: string) => void;
};

function CafeteriaPin({ position, cafeterias, selectedId, onSelect }: CafeteriaPinProps) {
  const map = useMap();
  const count = cafeterias.length;
  const title = cafeterias.map((cafeteria) => cafeteria.name).join("、");
  const isSelected = cafeterias.some((cafeteria) => cafeteria.id === selectedId);
  return (
    <Marker
      key={title}
      position={position}
      icon={createPinIcon(count, isSelected)}
      title={title}
      alt={title}
      zIndexOffset={isSelected ? 1000 : 0}
      eventHandlers={count === 1 ? { click: () => onSelect(cafeterias[0].id) } : undefined}
    >
      {count > 1 && (
        <Popup
          className="cafeteriaMapPopup"
          maxHeight={180}
          autoPanPaddingTopLeft={[64, 12]}
          autoPanPaddingBottomRight={[12, 24]}
        >
          <ul className="cafeteriaMapPopupList" aria-label={`この場所の施設（${count}件）`}>
            {cafeterias.map((cafeteria) => (
              <li key={cafeteria.id}>
                <button
                  type="button"
                  className={`cafeteriaMapPopupItem${cafeteria.id === selectedId ? " isSelected" : ""}`}
                  aria-pressed={cafeteria.id === selectedId}
                  onClick={() => {
                    onSelect(cafeteria.id);
                    map.closePopup();
                  }}
                >
                  <span>{cafeteria.name}</span>
                  <CafeteriaCategoryBadge category={cafeteria.category} />
                </button>
              </li>
            ))}
          </ul>
        </Popup>
      )}
    </Marker>
  );
}

type CafeteriaMapProps = {
  cafeterias: Cafeteria[];
  selected: Cafeteria | null;
  onSelect: (id: string) => void;
};

function CafeteriaMarkers({ cafeterias, selected, onSelect }: CafeteriaMapProps) {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvent("zoomend", () => setZoom(map.getZoom()));
  const locations = useMemo(() => groupByLocation(cafeterias), [cafeterias]);
  const selectedId = selected?.id ?? null;

  return locations.map(([key, group]) => {
    const center = L.latLng(group[0].lat, group[0].lng);
    if (group.length === 1 || zoom < MAX_ZOOM) {
      return <CafeteriaPin key={key} position={center} cafeterias={group} selectedId={selectedId} onSelect={onSelect} />;
    }

    // 同じ建物の店舗を画面上で広げ、線の起点に実際の座標を残す。
    const origin = map.project(center, zoom);
    const radius = Math.max(36, (group.length * 60) / (2 * Math.PI));
    return group.map((cafeteria, index) => {
      const angle = (index * 2 * Math.PI) / group.length;
      const offset = L.point(Math.cos(angle) * radius, Math.sin(angle) * radius);
      const position = map.unproject(origin.add(offset), zoom);
      return (
        <Fragment key={cafeteria.id}>
          <Polyline positions={[center, position]} pathOptions={{ color: "#526783", weight: 2 }} interactive={false} />
          <CafeteriaPin position={position} cafeterias={[cafeteria]} selectedId={selectedId} onSelect={onSelect} />
        </Fragment>
      );
    });
  });
}

function CafeteriaMap({ cafeterias, selected, onSelect }: CafeteriaMapProps) {
  return (
    <div className="cafeteriaMap">
      <MapContainer
        className="cafeteriaMapCanvas"
        bounds={CAMPUS_BOUNDS}
        maxBounds={PAN_BOUNDS}
        maxBoundsViscosity={1.0}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        scrollWheelZoom
        zoomControl={false}
      >
        <ZoomControl zoomInTitle="地図を拡大" zoomOutTitle="地図を縮小" />
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
        />
        <CafeteriaMarkers cafeterias={cafeterias} selected={selected} onSelect={onSelect} />
        <MapSelectionSync selected={selected} />
        <MapResizeSync />
      </MapContainer>
    </div>
  );
}

export default CafeteriaMap;
