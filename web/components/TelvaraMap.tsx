
"use client";

import { useEffect, useState } from "react";
import maplibregl, {
  type FilterSpecification,
  type GeoJSONSource,
  type Map as MapLibreMap,
  type Marker,
} from "maplibre-gl";

import "maplibre-gl/dist/maplibre-gl.css";

import type { FeatureCollection, Polygon } from "geojson";
import type { CongestionConfig, Location, Meta } from "@/lib/types";
import { getLevel } from "@/lib/congestion";

import {
  FALLBACK_STYLE,
  TELVARA_BOUNDS,
  maptilerStyleUrl,
  type BasemapStatus,
} from "@/lib/maptiler";

import {
  loadBasemap,
  loadCells,
  type BasemapCollection,
  type CellCollection,
  type CellFeature,
  type CellProps,
} from "@/lib/geo";

// --------------------------------------------------
// Map constants
// --------------------------------------------------

const SRC_BASEMAP = "telvara-basemap";
const SRC_CELLS = "telvara-cells";
const SRC_SELECTED = "telvara-selected";

const LAYER_CELLS = "cells-fill";

const NODATA_LEVEL = "nodata";
const NODATA_COLOR = "#334155";

// --------------------------------------------------
// Filters
// --------------------------------------------------

const kindIs = (kind: string): FilterSpecification => [
  "==",
  ["get", "kind"],
  kind,
];

const roadOfClass = (cls: string): FilterSpecification => [
  "all",
  ["==", ["get", "kind"], "road"],
  ["==", ["get", "class"], cls],
];

// --------------------------------------------------
// Component props
// --------------------------------------------------

interface Props {
  locations: Location[];
  meta: Meta;
  demands: number[];
  selectedLocation: Location | null;
  onCellClick: (loc: Location) => void;
  onBasemapStatus?: (status: BasemapStatus) => void;
}

// --------------------------------------------------
// Runtime state
// --------------------------------------------------

interface Runtime {
  map: MapLibreMap | null;
  cells: CellCollection | null;
  cellByIdx: Map<number, CellFeature>;

  locations: Location[];
  demands: number[];
  congestion: CongestionConfig;

  selectedIdx: number | null;

  styleReady: boolean;
  fellBack: boolean;

  onCellClick: (loc: Location) => void;
  onBasemapStatus: (status: BasemapStatus) => void;
}

// --------------------------------------------------
// Build traffic cell collection
// --------------------------------------------------

function buildCellCollection(
  cells: CellCollection,
  demands: number[],
  congestion: CongestionConfig
): CellCollection {
  return {
    type: "FeatureCollection",

    features: cells.features.map((feature): CellFeature => {
      const idx = feature.properties.idx;

      const demand =
        demands.length > 0 ? demands[idx] : undefined;

      if (demand === undefined) {
        return {
          type: "Feature",
          geometry: feature.geometry,
          properties: {
            idx,
            demand: null,
            level: NODATA_LEVEL,
            color: NODATA_COLOR,
          },
        };
      }

      const level = getLevel(demand, congestion);

      return {
        type: "Feature",
        geometry: feature.geometry,
        properties: {
          idx,
          demand,
          level: level.key,
          color: level.color,
        },
      };
    }),
  };
}

// --------------------------------------------------
// Selected cell collection
// --------------------------------------------------

function selectedCollection(
  feature: CellFeature | undefined
): FeatureCollection<Polygon> {
  return {
    type: "FeatureCollection",
    features: feature ? [feature] : [],
  };
}

// --------------------------------------------------
// Escape HTML
// --------------------------------------------------

function escapeHtml(text: string): string {
  const entities: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };

  return text.replace(/[&<>"']/g, (character) => {
    return entities[character];
  });
}

// --------------------------------------------------
// Popup content
// --------------------------------------------------

function popupHtml(
  loc: Location,
  demand: number | null | undefined,
  congestion: CongestionConfig
): string {
  const detail =
    demand === null || demand === undefined
      ? "No data"
      : `${getLevel(demand, congestion).label} · ${(demand * 100).toFixed(1)}%`;

  return (
    `<div style="font-weight:600">${escapeHtml(loc.name)}</div>` +
    `<div style="color:#94a3b8">${escapeHtml(loc.region)} · ${escapeHtml(detail)}</div>`
  );
}

// --------------------------------------------------
// Add region labels
// --------------------------------------------------

function addRegionLabels(
  map: MapLibreMap,
  basemap: BasemapCollection
): Marker[] {
  const markers: Marker[] = [];

  for (const feature of basemap.features) {
    if (
      feature.properties?.kind !== "label" ||
      feature.geometry.type !== "Point"
    ) {
      continue;
    }

    const role = String(
      feature.properties.role ?? "region"
    );

    const element = document.createElement("div");

    element.className = `telvara-label telvara-label--${role}`;

    element.textContent = String(
      feature.properties.name ?? ""
    );

    const [lng, lat] = feature.geometry.coordinates as [
      number,
      number
    ];

    const marker = new maplibregl.Marker({
      element,
      anchor: "center",
    })
      .setLngLat([lng, lat])
      .addTo(map);

    markers.push(marker);
  }

  return markers;
}

// --------------------------------------------------
// Install Telvara layers
// --------------------------------------------------

async function installTelvaraLayers(
  map: MapLibreMap,
  rt: Runtime
): Promise<void> {
  const [basemap, cells] = await Promise.all([
    loadBasemap(),
    loadCells(),
  ]);

  // Prevent installation on an old or replaced map.
  if (rt.map !== map || map.getSource(SRC_BASEMAP)) {
    return;
  }

  rt.cells = cells;

  rt.cellByIdx = new Map(
    cells.features.map((feature) => [
      feature.properties.idx,
      feature,
    ])
  );

  // Sources
  map.addSource(SRC_BASEMAP, {
    type: "geojson",
    data: basemap,
  });

  map.addSource(SRC_CELLS, {
    type: "geojson",
    data: buildCellCollection(
      cells,
      rt.demands,
      rt.congestion
    ),
  });

  map.addSource(SRC_SELECTED, {
    type: "geojson",
    data: selectedCollection(
      rt.selectedIdx !== null
        ? rt.cellByIdx.get(rt.selectedIdx)
        : undefined
    ),
  });

  // ------------------------------------------------
  // Base layers
  // ------------------------------------------------

  map.addLayer({
    id: "shallows-fill",
    type: "fill",
    source: SRC_BASEMAP,
    filter: kindIs("shallows"),
    paint: {
      "fill-color": "#38bdf8",
      "fill-opacity": 0.14,
    },
  });

  map.addLayer({
    id: "island-fill",
    type: "fill",
    source: SRC_BASEMAP,
    filter: kindIs("island"),
    paint: {
      "fill-color": "#1c2b24",
    },
  });

  map.addLayer({
    id: "parks-fill",
    type: "fill",
    source: SRC_BASEMAP,
    filter: kindIs("park"),
    paint: {
      "fill-color": "#166534",
      "fill-opacity": 0.6,
    },
  });

  map.addLayer({
    id: "buildings-fill",
    type: "fill",
    source: SRC_BASEMAP,
    filter: kindIs("building"),
    minzoom: 12.5,
    paint: {
      "fill-color": "#4b5563",
      "fill-opacity": 0.75,
    },
  });

  // ------------------------------------------------
  // Traffic heatmap cells
  // ------------------------------------------------

  map.addLayer({
    id: LAYER_CELLS,
    type: "fill",
    source: SRC_CELLS,
    paint: {
      "fill-color": ["get", "color"],
      "fill-opacity": 0.62,
    },
  });

  map.addLayer({
    id: "cells-outline",
    type: "line",
    source: SRC_CELLS,
    paint: {
      "line-color": "#020617",
      "line-width": 0.4,
      "line-opacity": 0.35,
    },
  });

  // ------------------------------------------------
  // Roads
  // ------------------------------------------------

  map.addLayer({
    id: "roads-local",
    type: "line",
    source: SRC_BASEMAP,
    filter: roadOfClass("local"),
    minzoom: 12,
    layout: {
      "line-cap": "round",
      "line-join": "round",
    },
    paint: {
      "line-color": "#e2e8f0",
      "line-width": [
        "interpolate",
        ["linear"],
        ["zoom"],
        12,
        0.4,
        16,
        2,
      ],
      "line-opacity": 0.35,
    },
  });

  map.addLayer({
    id: "roads-secondary",
    type: "line",
    source: SRC_BASEMAP,
    filter: roadOfClass("secondary"),
    layout: {
      "line-cap": "round",
      "line-join": "round",
    },
    paint: {
      "line-color": "#f1f5f9",
      "line-width": [
        "interpolate",
        ["linear"],
        ["zoom"],
        10,
        0.6,
        16,
        3.5,
      ],
      "line-opacity": 0.5,
    },
  });

  map.addLayer({
    id: "roads-primary",
    type: "line",
    source: SRC_BASEMAP,
    filter: roadOfClass("primary"),
    layout: {
      "line-cap": "round",
      "line-join": "round",
    },
    paint: {
      "line-color": "#f8fafc",
      "line-width": [
        "interpolate",
        ["linear"],
        ["zoom"],
        9,
        1,
        12,
        2.2,
        16,
        5.5,
      ],
      "line-opacity": 0.7,
    },
  });

  // ------------------------------------------------
  // Island outline
  // ------------------------------------------------

  map.addLayer({
    id: "island-outline",
    type: "line",
    source: SRC_BASEMAP,
    filter: kindIs("island"),
    layout: {
      "line-join": "round",
    },
    paint: {
      "line-color": "#7dd3fc",
      "line-width": 1.6,
      "line-opacity": 0.8,
    },
  });

  // ------------------------------------------------
  // Selected cell outline
  // ------------------------------------------------

  map.addLayer({
    id: "selected-outline",
    type: "line",
    source: SRC_SELECTED,
    paint: {
      "line-color": "#ffffff",
      "line-width": 3,
      "line-dasharray": [2, 1.5],
    },
  });
}

// --------------------------------------------------
// Main TelvaraMap component
// --------------------------------------------------

export default function TelvaraMap({
  locations,
  meta,
  demands,
  selectedLocation,
  onCellClick,
  onBasemapStatus,
}: Props) {
  const [rt] = useState<Runtime>(() => ({
    map: null,
    cells: null,
    cellByIdx: new Map(),

    locations: [],
    demands: [],
    congestion: {},

    selectedIdx: null,

    styleReady: false,
    fellBack: false,

    onCellClick: () => { },
    onBasemapStatus: () => { },
  }));

  const [container, setContainer] =
    useState<HTMLDivElement | null>(null);

  // ------------------------------------------------
  // Keep runtime synced with React props
  // ------------------------------------------------

  useEffect(() => {
    rt.locations = locations;
  }, [locations, rt]);

  useEffect(() => {
    rt.onCellClick = onCellClick;
  }, [onCellClick, rt]);

  useEffect(() => {
    rt.onBasemapStatus =
      onBasemapStatus ?? (() => { });
  }, [onBasemapStatus, rt]);

  // ------------------------------------------------
  // Create and initialize MapLibre map
  // ------------------------------------------------

  useEffect(() => {
    if (!container) return;

    let disposed = false;

    const styleUrl = maptilerStyleUrl();

    rt.onBasemapStatus(
      styleUrl ? "maptiler" : "no-key"
    );

    const map = new maplibregl.Map({
      container,

      style: styleUrl ?? FALLBACK_STYLE,

      // Initial map position.
      bounds: TELVARA_BOUNDS,

      fitBoundsOptions: {
        padding: 50,
        maxZoom: 9,
      },

      // Zoom limits.
      minZoom: 0,
      maxZoom: 20,

      // Navigation controls.
      dragPan: true,
      scrollZoom: true,
      doubleClickZoom: true,
      touchZoomRotate: true,
      keyboard: true,

      // Disable map rotation.
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,

      attributionControl: {
        compact: true,
      },
    });

    rt.map = map;
    rt.styleReady = false;
    rt.fellBack = false;

    // Navigation controls.
    map.addControl(
      new maplibregl.NavigationControl({
        showCompass: false,
      }),
      "top-right"
    );

    map.addControl(
      new maplibregl.ScaleControl({
        unit: "metric",
        maxWidth: 120,
      }),
      "bottom-right"
    );

    // ------------------------------------------------
    // Responsive map resizing
    // ------------------------------------------------

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });

    resizeObserver.observe(container);

    requestAnimationFrame(() => {
      map.resize();
    });

    // ------------------------------------------------
    // Install custom layers whenever style loads
    // ------------------------------------------------

    map.on("style.load", () => {
      if (disposed || rt.map !== map) {
        return;
      }

      rt.styleReady = true;

      installTelvaraLayers(map, rt).catch((error) => {
        console.error(
          "[telvara] layer installation failed",
          error
        );
      });
    });

    // Initial map fit.
    map.on("load", () => {
      map.resize();

      map.fitBounds(TELVARA_BOUNDS, {
        padding: 50,
        maxZoom: 9,
        duration: 0,
      });
    });

    // ------------------------------------------------
    // Map style fallback
    // ------------------------------------------------

    map.on("error", (event: { error?: Error }) => {
      if (!rt.styleReady && !rt.fellBack) {
        rt.fellBack = true;

        rt.onBasemapStatus("fallback");

        map.setStyle(FALLBACK_STYLE);

        return;
      }

      console.warn(
        "[telvara] map error",
        event.error?.message
      );
    });

    // ------------------------------------------------
    // Cell popup
    // ------------------------------------------------

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      className: "telvara-popup",
    });

    map.on("mousemove", LAYER_CELLS, (event) => {
      const props = event.features?.[0]
        ?.properties as Partial<CellProps> | undefined;

      if (!props || typeof props.idx !== "number") {
        return;
      }

      const loc = rt.locations[props.idx];

      if (!loc) return;

      map.getCanvas().style.cursor = "pointer";

      popup
        .setLngLat(event.lngLat)
        .setHTML(
          popupHtml(
            loc,
            props.demand,
            rt.congestion
          )
        );

      if (!popup.isOpen()) {
        popup.addTo(map);
      }
    });

    map.on("mouseleave", LAYER_CELLS, () => {
      map.getCanvas().style.cursor = "";
      popup.remove();
    });

    // ------------------------------------------------
    // Cell click
    // ------------------------------------------------

    map.on("click", LAYER_CELLS, (event) => {
      const props = event.features?.[0]
        ?.properties as Partial<CellProps> | undefined;

      if (!props || typeof props.idx !== "number") {
        return;
      }

      const loc = rt.locations[props.idx];

      if (loc) {
        rt.onCellClick(loc);
      }
    });

    // ------------------------------------------------
    // Region labels
    // ------------------------------------------------

    let markers: Marker[] = [];

    loadBasemap()
      .then((basemap) => {
        if (!disposed) {
          markers = addRegionLabels(map, basemap);
        }
      })
      .catch((error) => {
        console.error(
          "[telvara] basemap load failed",
          error
        );
      });

    // ------------------------------------------------
    // Cleanup
    // ------------------------------------------------

    return () => {
      disposed = true;

      rt.map = null;

      resizeObserver.disconnect();

      markers.forEach((marker) => marker.remove());

      popup.remove();

      map.remove();
    };
  }, [container, rt]);

  // --------------------------------------------------
  // Update traffic colours when data changes
  // --------------------------------------------------

  useEffect(() => {
    rt.demands = demands;
    rt.congestion = meta.congestion;

    const source = rt.map?.getSource(
      SRC_CELLS
    ) as GeoJSONSource | undefined;

    if (source && rt.cells) {
      source.setData(
        buildCellCollection(
          rt.cells,
          demands,
          meta.congestion
        )
      );
    }
  }, [demands, meta, rt]);

  // --------------------------------------------------
  // Selected cell highlight
  // --------------------------------------------------

  useEffect(() => {
    rt.selectedIdx = selectedLocation?.idx ?? null;

    const map = rt.map;

    if (!map) return;

    const source = map.getSource(
      SRC_SELECTED
    ) as GeoJSONSource | undefined;

    if (source) {
      source.setData(
        selectedCollection(
          rt.selectedIdx !== null
            ? rt.cellByIdx.get(rt.selectedIdx)
            : undefined
        )
      );
    }

    // Move to the selected location only when it is
    // outside the current visible map area.
    if (selectedLocation) {
      const target: [number, number] = [
        selectedLocation.lng,
        selectedLocation.lat,
      ];

      if (!map.getBounds().contains(target)) {
        map.easeTo({
          center: target,
          zoom: Math.max(map.getZoom(), 13.5),
          duration: 900,
        });
      }
    }
  }, [selectedLocation, rt]);

  // --------------------------------------------------
  // Map container
  // --------------------------------------------------

  return (
    <div
      ref={setContainer}
      className="absolute inset-0 h-full w-full"
      role="region"
      aria-label="Telvara traffic map"
    />
  );
}
