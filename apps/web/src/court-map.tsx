import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, MapPin } from "lucide-react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Court, Venue } from "./venues-api";

export default function CourtMap({ court, venue }: { court: Court; venue: Pick<Venue, "name" | "address" | "city"> }) {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const { latitude, longitude } = court;
  const title = `${venue.name} · ${court.name}`;

  useEffect(() => {
    if (!container.current || latitude === null || longitude === null) return;
    const position = L.latLng(latitude, longitude);
    const map = L.map(container.current, {
      scrollWheelZoom: false, attributionControl: false, zoomControl: false,
    }).setView(position, 16);
    L.control.zoom({ position: "topright" }).addTo(map);
    L.control.attribution({ prefix: false }).addTo(map);
    const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
    });
    let loaded = false;
    tiles.on("tileload", () => { loaded = true; setFailed(false); });
    tiles.on("load", () => setFailed(!loaded));
    tiles.addTo(map);
    const icon = L.divIcon({ className: "court-pin", iconSize: [26, 26], iconAnchor: [13, 26] });
    L.marker(position, { icon, title, alt: title, interactive: false, keyboard: false }).addTo(map);
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(container.current);
    return () => {
      observer.disconnect();
      map.remove();
    };
  }, [latitude, longitude, title]);

  if (latitude === null || longitude === null) {
    return <p>Map unavailable for {title}.</p>;
  }
  const link = `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=18/${latitude}/${longitude}`;
  return (
    <figure className="court-map">
      <div ref={container} className="map-surface" role="region" aria-label={`Demo location for ${title}`} />
      {failed && <p className="map-fallback">{venue.address}, {venue.city} · Map tiles unavailable</p>}
      <figcaption>
        <span><MapPin size={14} aria-hidden />{court.name} · Demo pin</span>
        <a href={link} target="_blank" rel="noreferrer">Open map <ArrowUpRight size={15} aria-hidden /></a>
      </figcaption>
    </figure>
  );
}
