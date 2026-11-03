"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MapApi } from "@/components/map/site-map";
import { SiteMap } from "@/components/map/site-map";
import type { LayerGroup } from "@/components/map/style";
import { ErrorState, Skeleton } from "@/components/states/states";
import { tr } from "@/lib/i18n";
import { useLive } from "@/lib/live/store";
import {
  useDelayCodes,
  useFleets,
  useGeofences,
  useSiteMeta,
  useUnitsMaster,
} from "@/lib/queries";
import { EventFeed, FeedToaster } from "./event-feed";
import { FleetPanel } from "./fleet-panel";
import { KpiStrip } from "./kpi-strip";
import { MapControls } from "./map-controls";
import { UnitDetail } from "./unit-detail";

const DEFAULT_LAYERS: Record<LayerGroup, boolean> = {
  geofences: true,
  roads: true,
  km: true,
  contours: true,
  benches: true,
  cameras: true,
  trail: true,
};

export function LiveView() {
  const meta = useSiteMeta();
  const units = useUnitsMaster();
  const fleets = useFleets();
  const geofences = useGeofences();
  const delayCodes = useDelayCodes();
  const selected = useLive((s) => s.selectedUnitId);
  const select = useLive((s) => s.select);
  const [layers, setLayers] = useState(DEFAULT_LAYERS);
  const [fleetOpen, setFleetOpen] = useState(true);
  const [feedOpen, setFeedOpen] = useState(true);
  const api = useRef<MapApi | null>(null);

  const iconOf = useMemo(
    () => Object.fromEntries((units.data ?? []).map((u) => [u.id, u.icon])),
    [units.data],
  );
  const gfName = useCallback(
    (id: string) => {
      const f = geofences.data?.features.find((x) => x.properties?.id === id);
      return (f?.properties?.name as string | undefined) ?? id;
    },
    [geofences.data],
  );

  // pintasan: "/" cari unit, Esc tutup panel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement;
      if (e.key === "/" && !typing) {
        e.preventDefault();
        setFleetOpen(true);
        requestAnimationFrame(() =>
          document.getElementById("unit-search")?.focus(),
        );
      } else if (e.key === "Escape") select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [select]);

  if (meta.isError || units.isError || fleets.isError) {
    return (
      <div className="p-6">
        <ErrorState
          message={tr(
            "Data peta atau daftar unit tidak bisa dimuat. Cek koneksi ke server lalu muat ulang halaman.",
          )}
          onRetry={() => {
            void meta.refetch();
            void units.refetch();
            void fleets.refetch();
          }}
        />
      </div>
    );
  }

  return (
    <div className="relative h-full min-h-[600px] overflow-hidden bg-bg [&_.maplibregl-ctrl-bottom-right]:right-[384px]! [&_.maplibregl-ctrl-bottom-right]:bottom-[88px]!">
      {meta.data ? (
        <SiteMap
          className="absolute inset-0"
          meta={meta.data}
          padding={{
            top: 24,
            right: selected || feedOpen ? 384 : 24,
            bottom: 100,
            left: fleetOpen ? 344 : 24,
          }}
          geofences={geofences.data ?? null}
          iconOf={iconOf}
          layers={layers}
          onReady={(a) => {
            api.current = a;
          }}
        />
      ) : (
        <Skeleton className="absolute inset-0 rounded-none" />
      )}

      {/* panel Armada */}
      <div className="pointer-events-none absolute top-3 bottom-[88px] left-3 flex">
        {fleetOpen ? (
          <div className="pointer-events-auto w-[320px]">
            {units.data && fleets.data ? (
              <FleetPanel
                units={units.data}
                fleets={fleets.data}
                onCollapse={() => setFleetOpen(false)}
              />
            ) : (
              <Skeleton className="h-full rounded-float" />
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setFleetOpen(true)}
            className="pointer-events-auto flex h-9 items-center gap-1 self-start rounded-control border border-line bg-surface-1/95 px-3 text-dense text-ink shadow-float hover:bg-surface-2"
          >
            {tr("Armada")} <ChevronRight className="size-4" aria-hidden />
          </button>
        )}
      </div>

      {/* panel kanan: detail unit, feed kejadian, atau pil ciutan */}
      {selected ? (
        <aside className="absolute top-3 right-3 bottom-[88px] w-[360px] overflow-hidden rounded-float border border-line bg-surface-1/95 shadow-float backdrop-blur">
          <UnitDetail
            unitId={selected}
            master={units.data?.find((u) => u.id === selected)}
            delayCodes={delayCodes.data ?? []}
          />
        </aside>
      ) : feedOpen ? (
        <aside className="absolute top-3 right-3 bottom-[88px] w-[360px] overflow-hidden rounded-float border border-line bg-surface-1/95 shadow-float backdrop-blur">
          <EventFeed
            geofenceName={gfName}
            onCollapse={() => setFeedOpen(false)}
          />
        </aside>
      ) : (
        <button
          type="button"
          onClick={() => setFeedOpen(true)}
          className="absolute top-3 right-3 flex h-9 items-center gap-1 rounded-control border border-line bg-surface-1/95 px-3 text-dense text-ink shadow-float hover:bg-surface-2"
        >
          <ChevronLeft className="size-4" aria-hidden />{" "}
          {tr("Kejadian terbaru")}
        </button>
      )}

      {/* toast kejadian baru saat feed diciutkan */}
      <FeedToaster enabled={!feedOpen && !selected} geofenceName={gfName} />

      {/* kontrol peta */}
      <div
        className={`absolute bottom-[88px] ${fleetOpen ? "left-[344px]" : "left-3"}`}
      >
        <MapControls
          layers={layers}
          onToggle={(g, v) => setLayers((l) => ({ ...l, [g]: v }))}
          onFit={() => api.current?.fitSite()}
        />
      </div>

      {/* strip KPI */}
      <div className="absolute right-3 bottom-3 left-3">
        <KpiStrip />
      </div>
    </div>
  );
}
