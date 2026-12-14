"use client";
import { MapContainer, TileLayer, CircleMarker, Popup } from "react-leaflet";
import "leaflet/dist/leaflet.css";

export default function MapView({
  lat,
  lng,
  shop,
}: {
  lat: number;
  lng: number;
  shop: string;
}) {
  return (
    <div
      style={{
        height: 240,
        width: "100%",
        borderRadius: 12,
        overflow: "hidden",
      }}
    >
      <MapContainer
        center={[lat, lng]}
        zoom={16}
        style={{ height: "100%", width: "100%" }}
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution={'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}
        />
        <CircleMarker center={[lat, lng]} radius={8} pathOptions={{ color: "#fff", fillColor: "#536e34", fillOpacity: 1 }}>
          <Popup>{shop}</Popup>
        </CircleMarker>
      </MapContainer>
    </div>
  );
}
