import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Anchor,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  Landmark,
  Loader2,
  MapPin,
  Mountain,
  Navigation,
  Plane,
  Plus,
  Route as RouteIcon,
  Search,
  Train,
  X,
} from 'lucide-react';
import { FACTION_COLORS, FACTION_LABELS } from '../../data/seedWorld';
import type { AgeEra, FactionId, NodeCategory } from '../../types/world';
import { useAutocompleteSuggestions } from './useAutocompleteSuggestions';

interface EarthScoutStudioProps {
  age: AgeEra;
  darkMode: boolean;
  focusCoord?: { lat: number; lng: number; zoom?: number; seq: number } | null;
  onMoveUnit: (id: string, lon: number, lat: number) => void;
  onMoveNode: (id: string, lon: number, lat: number) => void;
  onCreateAuthoredNode: (
    category: NodeCategory,
    name: string,
    lon: number,
    lat: number,
    faction: FactionId
  ) => void;
  onCreateAuthoredUnit: (label: string, lon: number, lat: number, faction: FactionId) => void;
  onJumpToStylizedAtlas: (lon: number, lat: number, zoom: number) => void;
  onCameraChange?: (cam: { lat: number; lng: number; zoom: number }) => void;
}

type GoogleMapTypeId = 'hybrid' | 'satellite' | 'terrain' | 'roadmap';

interface ScoutedPoi {
  id: string;
  name: string;
  address?: string;
  lat: number;
  lng: number;
  tagLabel: string;
}

interface RouteSummary {
  distanceKm: number;
  driveMinutes: number;
  marchHours: number;
  motorHours: number;
  originName: string;
  destinationName: string;
}

type TacticalTagId = 'ports' | 'airports' | 'rail' | 'forts' | 'passes';

const TACTICAL_TAGS: {
  id: TacticalTagId;
  label: string;
  includedTypes?: string[];
  textQuery?: string;
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'ports', label: 'Ports & Harbors', includedTypes: ['marina', 'ferry_terminal'], Icon: Anchor },
  { id: 'airports', label: 'Airfields', includedTypes: ['airport'], Icon: Plane },
  { id: 'rail', label: 'Rail Hubs', includedTypes: ['train_station'], Icon: Train },
  { id: 'forts', label: 'Historic Forts', includedTypes: ['historical_landmark'], Icon: Landmark },
  { id: 'passes', label: 'Bridges & Passes', textQuery: 'bridge mountain pass', Icon: Mountain },
];

const PLACE_KINDS: { id: NodeCategory | 'unit'; label: string }[] = [
  { id: 'place', label: 'City / Town' },
  { id: 'fort', label: 'Fortress' },
  { id: 'base', label: 'Naval Base' },
  { id: 'airfield', label: 'Airfield' },
  { id: 'depot', label: 'Supply Depot' },
  { id: 'crossing', label: 'Bridge / Crossing' },
  { id: 'unit', label: 'Unit Counter' },
];

const FACTIONS: FactionId[] = ['compact', 'turkey', 'greece', 'spain', 'france', 'other'];

function detectQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('429') ||
    msg.includes('QuotaExceeded')
  );
}

/**
 * Renders the user's authored frontlines/borders/supply routes as native Google Maps polylines
 * held strictly in useRef to prevent re-render thrashing.
 */
const AtlasLinesOverlay: React.FC<{ age: AgeEra; visible: boolean }> = ({ age, visible }) => {
  const map = useMap();
  const polylinesRef = useRef<google.maps.Polyline[]>([]);

  useEffect(() => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    if (!map || !visible) return;

    const created: google.maps.Polyline[] = [];
    for (const line of age.lines) {
      if (!line.pts || line.pts.length < 2) continue;
      const color =
        (line.side ? FACTION_COLORS[line.side] : undefined) ||
        (line.category === 'front'
          ? '#b84237'
          : line.category === 'supply'
            ? '#3e7a6d'
            : '#8c7042');
      const poly = new google.maps.Polyline({
        path: line.pts.map(([lon, lat]) => ({ lat, lng: lon })),
        strokeColor: color,
        strokeOpacity: line.category === 'front' ? 0.9 : 0.72,
        strokeWeight: line.category === 'front' ? 3.5 : 2.2,
        geodesic: true,
        map,
      });
      created.push(poly);
    }

    for (const cf of age.coupledFronts || []) {
      if (!cf.arcPts || cf.arcPts.length < 2) continue;
      const poly = new google.maps.Polyline({
        path: cf.arcPts.map(([lon, lat]) => ({ lat, lng: lon })),
        strokeColor: '#c94c3e',
        strokeOpacity: 0.92,
        strokeWeight: 4,
        geodesic: true,
        map,
      });
      created.push(poly);
    }

    polylinesRef.current = created;
    return () => {
      created.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [map, visible, age.lines, age.coupledFronts]);

  return null;
};

/**
 * Computes & renders a real-world road route between two Atlas endpoints using the modern
 * Routes API (`useMapsLibrary('routes').Route.computeRoutes`).
 */
const RealRoadRouteLayer: React.FC<{
  originLat: number | null;
  originLng: number | null;
  originName: string;
  destLat: number | null;
  destLng: number | null;
  destName: string;
  routeTrigger: number;
  onSummary: (summary: RouteSummary | null) => void;
  onStatus: (state: { loading: boolean; error: string | null }) => void;
}> = ({
  originLat,
  originLng,
  originName,
  destLat,
  destLng,
  destName,
  routeTrigger,
  onSummary,
  onStatus,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastKeyRef = useRef<string | null>(null);
  const onSummaryRef = useRef(onSummary);
  const onStatusRef = useRef(onStatus);

  useEffect(() => {
    onSummaryRef.current = onSummary;
    onStatusRef.current = onStatus;
  });

  useEffect(() => {
    if (
      routeTrigger === 0 ||
      originLat === null ||
      originLng === null ||
      destLat === null ||
      destLng === null
    ) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastKeyRef.current = null;
      onSummaryRef.current(null);
      onStatusRef.current({ loading: false, error: null });
      return;
    }

    if (!routesLib || !map) return;

    const requestKey = `${originLat.toFixed(4)},${originLng.toFixed(4)}->${destLat.toFixed(4)},${destLng.toFixed(4)}#${routeTrigger}`;
    if (lastKeyRef.current === requestKey) return;

    let cancelled = false;
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    lastKeyRef.current = requestKey;
    onStatusRef.current({ loading: true, error: null });

    const request: google.maps.routes.ComputeRoutesRequest = {
      origin: { lat: originLat, lng: originLng },
      destination: { lat: destLat, lng: destLng },
      travelMode: 'DRIVING',
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
    };

    routesLib.Route.computeRoutes(request)
      .then(({ routes }) => {
        if (cancelled) return;
        if (!routes || routes.length === 0) {
          onSummaryRef.current(null);
          onStatusRef.current({ loading: false, error: 'No drivable land route between these points.' });
          return;
        }
        const primary = routes[0];
        const polys = primary.createPolylines();
        polys.forEach((p) => {
          p.setOptions({
            strokeColor: '#d99b38',
            strokeOpacity: 0.95,
            strokeWeight: 5,
          });
          p.setMap(map);
        });
        polylinesRef.current = polys;

        if (primary.viewport) {
          map.fitBounds(primary.viewport, 70);
        }

        const distanceKm = (primary.distanceMeters ?? 0) / 1000;
        const driveMinutes = (primary.durationMillis ?? 0) / 60000;
        onSummaryRef.current({
          distanceKm,
          driveMinutes,
          marchHours: distanceKm / 4.2,
          motorHours: distanceKm / 42,
          originName,
          destinationName: destName,
        });
        onStatusRef.current({ loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (detectQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onSummaryRef.current(null);
        onStatusRef.current({
          loading: false,
          error: err instanceof Error ? err.message : 'Unable to compute route.',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originLat, originLng, destLat, destLng, originName, destName, routeTrigger]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

const EarthScoutInner: React.FC<EarthScoutStudioProps> = ({
  age,
  darkMode,
  focusCoord,
  onMoveUnit,
  onMoveNode,
  onCreateAuthoredNode,
  onCreateAuthoredUnit,
  onJumpToStylizedAtlas,
  onCameraChange,
}) => {
  const map = useMap();
  const placesLib = useMapsLibrary('places');

  const [mapTypeId, setMapTypeId] = useState<GoogleMapTypeId>('hybrid');
  const [showAtlasUnits, setShowAtlasUnits] = useState(true);
  const [showAtlasNodes, setShowAtlasNodes] = useState(true);
  const [showAtlasLines, setShowAtlasLines] = useState(true);

  const [cameraCenter, setCameraCenter] = useState<{ lat: number; lng: number }>({
    lat: focusCoord?.lat ?? 41.05,
    lng: focusCoord?.lng ?? 26.35,
  });
  const cameraZoomRef = useRef<number>(focusCoord?.zoom ?? 8);

  useEffect(() => {
    if (!map || !focusCoord) return;
    map.panTo({ lat: focusCoord.lat, lng: focusCoord.lng });
    if (focusCoord.zoom) {
      map.setZoom(focusCoord.zoom);
      cameraZoomRef.current = focusCoord.zoom;
    }
  }, [map, focusCoord?.seq, focusCoord?.lat, focusCoord?.lng, focusCoord?.zoom]);

  // Search & Tactical Tag Scouting (strictly transient on Google Maps)
  const [searchInput, setSearchInput] = useState('');
  const { suggestions, isLoading: searchLoading, error: searchError, retry, resetSession } =
    useAutocompleteSuggestions(searchInput, cameraCenter.lat, cameraCenter.lng);
  const [activeTag, setActiveTag] = useState<TacticalTagId | null>(null);
  const [tagLoading, setTagLoading] = useState(false);
  const [tagError, setTagError] = useState<string | null>(null);
  const [scoutedPois, setScoutedPois] = useState<ScoutedPoi[]>([]);
  const [selectedPoi, setSelectedPoi] = useState<ScoutedPoi | null>(null);

  // Click-to-author custom worldbuilding pin directly on satellite/terrain coordinates
  const [placeMode, setPlaceMode] = useState(false);
  const [pendingCoord, setPendingCoord] = useState<{ lat: number; lng: number } | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftKind, setDraftKind] = useState<NodeCategory | 'unit'>('fort');
  const [draftFaction, setDraftFaction] = useState<FactionId>('compact');

  // Real Road Logistics Router
  const [routerOpen, setRouterOpen] = useState(false);
  const [originId, setOriginId] = useState<string>('');
  const [destId, setDestId] = useState<string>('');
  const [routeTrigger, setRouteTrigger] = useState(0);
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);
  const [routeStatus, setRouteStatus] = useState<{ loading: boolean; error: string | null }>({
    loading: false,
    error: null,
  });

  // Curated Atlas waypoints for routing dropdown
  const atlasWaypoints = useMemo(() => {
    const items: { id: string; label: string; lat: number; lng: number; kind: string }[] = [];
    for (const n of age.nodes) {
      if (['place', 'fort', 'base', 'airfield', 'depot', 'crossing'].includes(n.category)) {
        items.push({ id: `node:${n.id}`, label: n.name, lat: n.lat, lng: n.lon, kind: n.category });
      }
    }
    for (const u of age.units) {
      items.push({ id: `unit:${u.id}`, label: `${u.label} (${u.echelon})`, lat: u.lat, lng: u.lon, kind: 'unit' });
    }
    return items.slice(0, 80);
  }, [age.nodes, age.units]);

  useEffect(() => {
    if (!originId && atlasWaypoints.length >= 2) {
      setOriginId(atlasWaypoints[0].id);
      setDestId(atlasWaypoints[1].id);
    }
  }, [atlasWaypoints, originId]);

  const originPoint = useMemo(
    () => atlasWaypoints.find((w) => w.id === originId) || null,
    [atlasWaypoints, originId]
  );
  const destPoint = useMemo(
    () => atlasWaypoints.find((w) => w.id === destId) || null,
    [atlasWaypoints, destId]
  );

  // Select a Places (New) autocomplete prediction -> fetchFields -> pan Google Map
  const handleSelectPrediction = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      const place = suggestion.placePrediction.toPlace();
      try {
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
        });
        const loc = place.location;
        if (loc && map) {
          const lat = loc.lat();
          const lng = loc.lng();
          if (place.viewport) {
            map.fitBounds(place.viewport);
          } else {
            map.panTo({ lat, lng });
            map.setZoom(12);
          }
          const poi: ScoutedPoi = {
            id: place.id || `${lat}_${lng}`,
            name: place.displayName || suggestion.placePrediction.text.text,
            address: place.formattedAddress || undefined,
            lat,
            lng,
            tagLabel: 'Search Result',
          };
          setScoutedPois([poi]);
          setSelectedPoi(poi);
        }
        setSearchInput('');
        resetSession();
      } catch (err: unknown) {
        if (detectQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        console.error('Place detail fetch failed:', err);
      }
    },
    [placesLib, map, resetSession]
  );

  // Run a Tactical Google Maps Tag Scout around the current map viewport
  const handleRunTagScout = useCallback(
    async (tag: (typeof TACTICAL_TAGS)[number]) => {
      if (!placesLib || !map) return;
      if (activeTag === tag.id) {
        setActiveTag(null);
        setScoutedPois([]);
        setSelectedPoi(null);
        setTagError(null);
        return;
      }

      const center = map.getCenter();
      if (!center) return;
      const cLat = center.lat();
      const cLng = center.lng();

      setActiveTag(tag.id);
      setTagLoading(true);
      setTagError(null);
      setSelectedPoi(null);

      try {
        const { Place } = placesLib;
        let placesResult: google.maps.places.Place[] = [];

        if (tag.includedTypes && tag.includedTypes.length > 0) {
          const res = await Place.searchNearby({
            fields: ['displayName', 'formattedAddress', 'location'],
            locationRestriction: { center: { lat: cLat, lng: cLng }, radius: 45000 },
            includedPrimaryTypes: tag.includedTypes,
            maxResultCount: 12,
          });
          placesResult = res.places || [];
        } else if (tag.textQuery) {
          const res = await Place.searchByText({
            textQuery: tag.textQuery,
            fields: ['displayName', 'formattedAddress', 'location'],
            locationBias: { center: { lat: cLat, lng: cLng }, radius: 45000 },
            maxResultCount: 12,
          });
          placesResult = res.places || [];
        }

        const mapped: ScoutedPoi[] = placesResult
          .filter((p) => p.location)
          .map((p, idx) => ({
            id: p.id || `poi_${idx}`,
            name: p.displayName || tag.label,
            address: p.formattedAddress || undefined,
            lat: p.location!.lat(),
            lng: p.location!.lng(),
            tagLabel: tag.label,
          }));

        setScoutedPois(mapped);
        if (mapped.length === 0) {
          setTagError(`No ${tag.label.toLowerCase()} found within 45 km of current view.`);
        }
      } catch (err: unknown) {
        if (detectQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setScoutedPois([]);
        setTagError(err instanceof Error ? err.message : 'Unable to scout area.');
      } finally {
        setTagLoading(false);
      }
    },
    [placesLib, map, activeTag]
  );

  // Limit visible atlas nodes on Earth Scout to key landmarks/installations for snappy performance
  const visibleNodes = useMemo(
    () =>
      showAtlasNodes
        ? age.nodes.filter((n) =>
            ['place', 'fort', 'base', 'airfield', 'industry', 'oil', 'depot', 'crossing', 'pin'].includes(
              n.category
            )
          )
        : [],
    [age.nodes, showAtlasNodes]
  );

  const handleCommitAuthoredPin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingCoord || !draftName.trim()) return;
    if (draftKind === 'unit') {
      onCreateAuthoredUnit(draftName.trim(), pendingCoord.lng, pendingCoord.lat, draftFaction);
    } else {
      onCreateAuthoredNode(
        draftKind,
        draftName.trim(),
        pendingCoord.lng,
        pendingCoord.lat,
        draftFaction
      );
    }
    setPendingCoord(null);
    setDraftName('');
    setPlaceMode(false);
  };

  return (
    <div className="relative h-full w-full overflow-hidden">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={{ lat: focusCoord?.lat ?? 41.05, lng: focusCoord?.lng ?? 26.35 }}
        defaultZoom={focusCoord?.zoom ?? 8}
        mapTypeId={mapTypeId}
        colorScheme={darkMode ? 'DARK' : 'LIGHT'}
        gestureHandling="greedy"
        disableDefaultUI={true}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        className="h-full w-full"
        onCameraChanged={(ev) => {
          const c = ev.detail?.center;
          const z = ev.detail?.zoom;
          if (typeof z === 'number' && Number.isFinite(z)) {
            cameraZoomRef.current = z;
          }
          if (c) {
            setCameraCenter({ lat: c.lat, lng: c.lng });
            onCameraChange?.({ lat: c.lat, lng: c.lng, zoom: cameraZoomRef.current });
          }
        }}
        onClick={(ev) => {
          setSelectedPoi(null);
          if (placeMode && ev.detail.latLng) {
            setPendingCoord({ lat: ev.detail.latLng.lat, lng: ev.detail.latLng.lng });
          }
        }}
      >
        <AtlasLinesOverlay age={age} visible={showAtlasLines} />

        <RealRoadRouteLayer
          originLat={originPoint?.lat ?? null}
          originLng={originPoint?.lng ?? null}
          originName={originPoint?.label ?? ''}
          destLat={destPoint?.lat ?? null}
          destLng={destPoint?.lng ?? null}
          destName={destPoint?.label ?? ''}
          routeTrigger={routeTrigger}
          onSummary={setRouteSummary}
          onStatus={setRouteStatus}
        />

        {/* Authored Atlas Cities / Forts / Bases (Draggable -> Syncs directly to Stylized Maps!) */}
        {visibleNodes.map((n) => (
          <AdvancedMarker
            key={`node-${n.id}`}
            position={{ lat: n.lat, lng: n.lon }}
            title={`${n.name} (${n.category}) — drag to reposition`}
            draggable
            onDragEnd={(e) => {
              if (e.latLng) onMoveNode(n.id, e.latLng.lng(), e.latLng.lat());
            }}
          >
            <div className="flex items-center gap-1 rounded-full border border-white/80 bg-[#23272c]/90 px-2 py-0.5 text-[10.5px] font-medium text-[#f8f5ef] shadow-md whitespace-nowrap">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: FACTION_COLORS[n.faction || 'other'] || '#c8a464' }}
              />
              <span>{n.name}</span>
            </div>
          </AdvancedMarker>
        ))}

        {/* Authored Atlas Units (Draggable NATO Counters -> Syncs directly to Stylized Maps!) */}
        {showAtlasUnits &&
          age.units.map((u) => (
            <AdvancedMarker
              key={`unit-${u.id}`}
              position={{ lat: u.lat, lng: u.lon }}
              title={`${u.label} [${u.echelon}] — drag to reposition`}
              draggable
              onDragEnd={(e) => {
                if (e.latLng) onMoveUnit(u.id, e.latLng.lng(), e.latLng.lat());
              }}
            >
              <div
                className="rounded-md border-2 border-white px-2 py-0.5 text-[10px] font-bold text-white shadow-lg whitespace-nowrap"
                style={{ backgroundColor: FACTION_COLORS[u.side] || '#6b5392' }}
              >
                {u.label} <span className="opacity-80">{u.echelon}</span>
              </div>
            </AdvancedMarker>
          ))}

        {/* Transient Google Maps Scouted POIs (Shown ONLY on Google Map — never exported to offline JSON) */}
        {scoutedPois.map((poi) => (
          <AdvancedMarker
            key={`poi-${poi.id}`}
            position={{ lat: poi.lat, lng: poi.lng }}
            title={poi.name}
            onClick={() => setSelectedPoi(poi)}
          >
            <Pin background="#d4a042" borderColor="#1d2126" glyphColor="#1d2126" />
          </AdvancedMarker>
        ))}

        {selectedPoi && (
          <InfoWindow
            position={{ lat: selectedPoi.lat, lng: selectedPoi.lng }}
            onCloseClick={() => setSelectedPoi(null)}
          >
            <div className="min-w-[190px] max-w-[260px] p-1 text-xs text-[#222529]">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[#8c7042]">
                {selectedPoi.tagLabel}
              </div>
              <div className="font-semibold text-sm mt-0.5">{selectedPoi.name}</div>
              {selectedPoi.address && (
                <div className="text-[11px] text-[#5f6367] mt-0.5">{selectedPoi.address}</div>
              )}
              <div className="font-mono-num text-[10.5px] text-[#6d7175] mt-1.5">
                {selectedPoi.lat.toFixed(4)}°N, {selectedPoi.lng.toFixed(4)}°E
              </div>
            </div>
          </InfoWindow>
        )}

        {/* Pending Coordinate Marker when Click-to-Place is active */}
        {pendingCoord && (
          <AdvancedMarker position={pendingCoord}>
            <Pin background="#3b7a8c" borderColor="#ffffff" glyphColor="#ffffff" />
          </AdvancedMarker>
        )}
      </GoogleMap>

      {/* Top-Left Floating Search & Tactical Tag Scout Strip */}
      <div className="pointer-events-none absolute top-3 left-3 z-20 flex flex-col gap-2 max-w-[420px] w-[92vw]">
        <div className="pointer-events-auto glass-panel rounded-2xl p-2 space-y-2">
          <div className="relative flex items-center gap-1.5">
            <Search className="h-3.5 w-3.5 text-[#8c7042] ml-1 shrink-0" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Scout real place, harbor, pass, or city on Google Maps…"
              className="flex-1 bg-transparent text-xs text-[#24272b] placeholder:text-[#868a8d] focus:outline-none py-1"
            />
            {searchLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#8c7042]" />}
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  resetSession();
                }}
                className="p-0.5 text-[#7b7f82] hover:text-[#2c2f33]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {searchError && (
            <div className="flex items-center justify-between rounded-xl bg-[#a8493c]/12 px-2.5 py-1.5 text-[11px] text-[#8f382d]">
              <span>Place search unavailable.</span>
              <button type="button" onClick={retry} className="underline font-medium">
                Retry
              </button>
            </div>
          )}

          {suggestions.length > 0 && (
            <div className="max-h-52 overflow-y-auto border-t border-[#2c2f33]/10 pt-1.5 space-y-0.5">
              {suggestions.map((s) => {
                const pred = s.placePrediction;
                if (!pred) return null;
                return (
                  <button
                    key={pred.placeId || pred.text.text}
                    type="button"
                    onClick={() => void handleSelectPrediction(s)}
                    className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-xs text-[#2c2f33] hover:bg-[#2c2f33]/8 transition-colors"
                  >
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-[#8c7042]" />
                    <span className="truncate">{pred.text.text}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Google Maps Native Tag / POI Scouting Chips */}
          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            {TACTICAL_TAGS.map((tag) => {
              const Icon = tag.Icon;
              const isOn = activeTag === tag.id;
              return (
                <button
                  key={tag.id}
                  type="button"
                  disabled={tagLoading}
                  onClick={() => void handleRunTagScout(tag)}
                  className={`flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-medium transition-colors ${
                    isOn
                      ? 'bg-[#2c2f33] text-[#fbf9f4]'
                      : 'bg-[#2c2f33]/6 text-[#454a4e] hover:bg-[#2c2f33]/12'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{tag.label}</span>
                </button>
              );
            })}
            {tagLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#8c7042] ml-1" />}
          </div>
          {tagError && <div className="text-[11px] text-[#8f382d] px-1">{tagError}</div>}
        </div>
      </div>

      {/* Top-Right Floating Map Type + World Overlay + Router + Sync Strip */}
      <div className="pointer-events-none absolute top-3 right-3 z-20 flex flex-col items-end gap-2">
        <div className="pointer-events-auto glass-panel flex flex-wrap items-center gap-1 rounded-2xl p-1.5 text-xs">
          {(['hybrid', 'satellite', 'terrain', 'roadmap'] as GoogleMapTypeId[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setMapTypeId(mode)}
              className={`rounded-xl px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
                mapTypeId === mode
                  ? 'bg-[#2c2f33] text-[#fbf9f4]'
                  : 'text-[#52575b] hover:bg-[#2c2f33]/8'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>

        <div className="pointer-events-auto glass-panel flex flex-wrap items-center gap-1 rounded-2xl p-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setShowAtlasUnits((v) => !v)}
            className={`flex items-center gap-1 rounded-xl px-2 py-1 font-medium transition-colors ${
              showAtlasUnits ? 'bg-[#8c7042]/18 text-[#5c4724]' : 'text-[#7b7f82]'
            }`}
          >
            {showAtlasUnits ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
            <span>Units</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAtlasNodes((v) => !v)}
            className={`flex items-center gap-1 rounded-xl px-2 py-1 font-medium transition-colors ${
              showAtlasNodes ? 'bg-[#8c7042]/18 text-[#5c4724]' : 'text-[#7b7f82]'
            }`}
          >
            {showAtlasNodes ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
            <span>Sites</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAtlasLines((v) => !v)}
            className={`flex items-center gap-1 rounded-xl px-2 py-1 font-medium transition-colors ${
              showAtlasLines ? 'bg-[#8c7042]/18 text-[#5c4724]' : 'text-[#7b7f82]'
            }`}
          >
            {showAtlasLines ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
            <span>Fronts</span>
          </button>

          <div className="mx-0.5 h-4 w-px bg-[#2c2f33]/12" />

          <button
            type="button"
            onClick={() => {
              setPlaceMode((v) => !v);
              setPendingCoord(null);
            }}
            className={`flex items-center gap-1 rounded-xl px-2.5 py-1 font-medium transition-colors ${
              placeMode
                ? 'bg-[#3b6a7a] text-white'
                : 'bg-[#2c2f33]/6 text-[#2c2f33] hover:bg-[#2c2f33]/12'
            }`}
          >
            <Crosshair className="h-3 w-3" />
            <span>{placeMode ? 'Click Map to Pin' : 'Author Pin'}</span>
          </button>

          <button
            type="button"
            onClick={() => setRouterOpen((v) => !v)}
            className={`flex items-center gap-1 rounded-xl px-2.5 py-1 font-medium transition-colors ${
              routerOpen
                ? 'bg-[#2c2f33] text-[#fbf9f4]'
                : 'bg-[#2c2f33]/6 text-[#2c2f33] hover:bg-[#2c2f33]/12'
            }`}
          >
            <RouteIcon className="h-3 w-3" />
            <span>Road Logistics</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const atlasZoom = Math.max(0.22, Math.min(16, Math.pow(2, cameraZoomRef.current - 5.53)));
              onJumpToStylizedAtlas(cameraCenter.lng, cameraCenter.lat, atlasZoom);
            }}
            title="Jump to these exact coordinates and zoom on the Stylized Canvas Atlas"
            className="flex items-center gap-1 rounded-xl bg-[#8c7042] px-2.5 py-1 font-medium text-[#faf7f0] hover:bg-[#765d35] transition-colors"
          >
            <Compass className="h-3 w-3" />
            <span>View on Atlas</span>
          </button>
        </div>

        {/* Collapsible Road Logistics Drawer */}
        {routerOpen && (
          <div className="pointer-events-auto glass-panel w-[310px] rounded-2xl p-3 text-xs space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-display font-semibold text-sm text-[#24272b]">
                Real Road Supply Route
              </span>
              <button
                type="button"
                onClick={() => setRouterOpen(false)}
                className="text-[#7b7f82] hover:text-[#2c2f33]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-1.5">
              <select
                value={originId}
                onChange={(e) => setOriginId(e.target.value)}
                className="w-full rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4] px-2.5 py-1.5 text-xs text-[#24272b]"
              >
                {atlasWaypoints.map((w) => (
                  <option key={w.id} value={w.id}>
                    From: {w.label}
                  </option>
                ))}
              </select>
              <select
                value={destId}
                onChange={(e) => setDestId(e.target.value)}
                className="w-full rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4] px-2.5 py-1.5 text-xs text-[#24272b]"
              >
                {atlasWaypoints.map((w) => (
                  <option key={w.id} value={w.id}>
                    To: {w.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!originPoint || !destPoint || routeStatus.loading}
                onClick={() => setRouteTrigger((n) => n + 1)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#2c2f33] py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#1f2226] disabled:opacity-45"
              >
                {routeStatus.loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Navigation className="h-3.5 w-3.5" />
                )}
                <span>Compute Route</span>
              </button>
              {routeSummary && (
                <button
                  type="button"
                  onClick={() => setRouteTrigger(0)}
                  className="rounded-xl border border-[#2c2f33]/14 px-2.5 py-1.5 text-[11px] text-[#5f6367]"
                >
                  Clear
                </button>
              )}
            </div>

            {routeStatus.error && (
              <div className="rounded-xl bg-[#a8493c]/12 px-2.5 py-1.5 text-[11px] text-[#8f382d]">
                {routeStatus.error}
              </div>
            )}

            {routeSummary && (
              <div className="rounded-xl bg-[#2c2f33]/6 p-2.5 space-y-1 text-[11px]">
                <div className="font-semibold text-[#24272b]">
                  {routeSummary.distanceKm.toFixed(1)} km via real roads
                </div>
                <div className="text-[#5f6367]">
                  Highway drive: <strong className="font-mono-num">{Math.round(routeSummary.driveMinutes)} min</strong>
                </div>
                <div className="text-[#5f6367]">
                  Motor convoy: <strong className="font-mono-num">{routeSummary.motorHours.toFixed(1)} h</strong> · Foot march:{' '}
                  <strong className="font-mono-num">{routeSummary.marchHours.toFixed(1)} h</strong>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Floating Author-Pin Modal when user clicks a satellite coordinate */}
      {pendingCoord && (
        <form
          onSubmit={handleCommitAuthoredPin}
          className="glass-panel absolute bottom-5 left-1/2 -translate-x-1/2 z-30 w-[380px] max-w-[94vw] rounded-2xl p-3.5 text-xs space-y-2.5 shadow-2xl"
        >
          <div className="flex items-center justify-between">
            <span className="font-display text-sm font-semibold text-[#24272b]">
              Author Atlas Marker at Real Coordinates
            </span>
            <button
              type="button"
              onClick={() => setPendingCoord(null)}
              className="text-[#7b7f82] hover:text-[#2c2f33]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="font-mono-num text-[11px] text-[#7b6137]">
            {pendingCoord.lat.toFixed(4)}°N, {pendingCoord.lng.toFixed(4)}°E (syncs across all map styles)
          </div>
          <input
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            placeholder="Custom name (e.g. Iron Bridge Redoubt, Maritsa Crossing)"
            required
            autoFocus
            className="w-full rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4] px-3 py-1.5 text-xs text-[#24272b] focus:border-[#8c7042] focus:outline-none"
          />
          <div className="flex flex-wrap gap-1">
            {PLACE_KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => setDraftKind(k.id)}
                className={`rounded-xl px-2 py-1 text-[11px] font-medium ${
                  draftKind === k.id
                    ? 'bg-[#2c2f33] text-[#fbf9f4]'
                    : 'bg-[#2c2f33]/6 text-[#454a4e]'
                }`}
              >
                {k.label}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-1.5">
              {FACTIONS.map((f) => (
                <button
                  key={f}
                  type="button"
                  title={FACTION_LABELS[f]}
                  onClick={() => setDraftFaction(f)}
                  className={`h-4 w-4 rounded-full border ${
                    draftFaction === f
                      ? 'scale-115 border-[#2c2f33] ring-2 ring-[#8c7042]/50'
                      : 'border-[#2c2f33]/25 opacity-75'
                  }`}
                  style={{ backgroundColor: FACTION_COLORS[f] }}
                />
              ))}
            </div>
            <button
              type="submit"
              className="flex items-center gap-1 rounded-xl bg-[#8c7042] px-3 py-1.5 text-xs font-semibold text-[#faf7f0] hover:bg-[#755c35]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add to World</span>
            </button>
          </div>
        </form>
      )}

      {/* Subtle Bottom-Left Coordinate Readout */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 glass-panel-soft rounded-xl px-2.5 py-1 font-mono-num text-[10.5px] text-[#454a4e]">
        {cameraCenter.lat.toFixed(3)}°N · {cameraCenter.lng.toFixed(3)}°E · Drag Atlas pins to sync
      </div>
    </div>
  );
};

export const EarthScoutStudio: React.FC<EarthScoutStudioProps> = (props) => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  if (!apiKey) {
    return (
      <div className="flex h-full w-full items-center justify-center p-8 text-center">
        <div className="glass-panel max-w-md rounded-3xl p-6 space-y-2">
          <h2 className="font-display text-lg font-semibold text-[#24272b]">
            Google Maps Key Not Configured
          </h2>
          <p className="text-xs text-[#5f6367] leading-relaxed">
            Set <code className="font-mono-num">VITE_GOOGLE_MAPS_API_KEY</code> in your environment
            to enable the isolated Earth Scout hybrid satellite and terrain view.
          </p>
        </div>
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey} language="en" region="US">
      <EarthScoutInner {...props} />
    </APIProvider>
  );
};
