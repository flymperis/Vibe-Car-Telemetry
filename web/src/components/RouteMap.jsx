import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

export default function RouteMap({ points = [], livePoint = null, height = '280px' }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [37.9838, 23.7275], // Athens default
      zoom: 12,
      zoomControl: true,
      attributionControl: true
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 19
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const validPts = (points || []).filter(
      (p) => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon))
    );

    if (validPts.length >= 2) {
      // Color-code segments by speed
      for (let i = 1; i < validPts.length; i++) {
        const a = validPts[i - 1];
        const b = validPts[i];
        const spd = Number(b.speed_kmh ?? b.gps_speed_kmh ?? 0);
        const color = spd >= 100 ? '#EF4444' : spd >= 60 ? '#F59E0B' : '#38BDF8';
        L.polyline(
          [
            [a.lat, a.lon],
            [b.lat, b.lon]
          ],
          { color, weight: 4, opacity: 0.9 }
        ).addTo(group);
      }

      // Start marker
      const first = validPts[0];
      L.circleMarker([first.lat, first.lon], {
        radius: 6,
        color: '#10B981',
        fillColor: '#10B981',
        fillOpacity: 1,
        weight: 2
      })
        .bindTooltip('Start', { direction: 'top' })
        .addTo(group);

      // End / current marker
      const last = validPts[validPts.length - 1];
      L.circleMarker([last.lat, last.lon], {
        radius: 7,
        color: '#F59E0B',
        fillColor: '#F59E0B',
        fillOpacity: 1,
        weight: 2
      })
        .bindTooltip(livePoint ? 'Live Vehicle' : 'Finish', { direction: 'top' })
        .addTo(group);

      const bounds = L.latLngBounds(validPts.map((p) => [p.lat, p.lon]));
      map.fitBounds(bounds, { padding: [26, 26], maxZoom: 15 });
    } else if (livePoint && Number.isFinite(Number(livePoint.lat)) && Number.isFinite(Number(livePoint.lon))) {
      L.circleMarker([livePoint.lat, livePoint.lon], {
        radius: 8,
        color: '#F59E0B',
        fillColor: '#F59E0B',
        fillOpacity: 0.9,
        weight: 3
      }).addTo(group);
      map.setView([livePoint.lat, livePoint.lon], 14);
    }
  }, [points, livePoint]);

  return (
    <div
      ref={containerRef}
      style={{ height }}
      className="w-full overflow-hidden rounded-lg border border-[#242C38]"
    />
  );
}
