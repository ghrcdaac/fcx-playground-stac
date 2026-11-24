import { useState } from "react";

import { clock, compact, duration, longDate, time } from "../format";
import { endOf, fetchJson, linksByRel, startOf } from "../stac/client";
import type { ColorRange } from "../stac/pointcloud";
import type { Collection, Item, Loaded } from "../stac/types";
import type { Appearance } from "../viewer/scene";
import { BackButton, Notice, Stat } from "./ui";

interface Props {
  collection: Loaded<Collection>;
  item: Loaded<Item>;
  range?: ColorRange;
  appearance: Appearance;
  onAppearance: (a: Appearance) => void;
  customized: boolean;
  onResetAppearance: () => void;
  loading?: string;
  error?: string;
  onBack: () => void;
  onShowMetadata: (value: unknown) => void;
}

const SENSOR: Record<string, string> = { radar: "Radar", lidar: "Lidar", sonar: "Sonar", eopc: "Photogrammetry" };

/** Third level: one flight (a STAC Item), how it is drawn, and where it came from. */
export function FlightView(props: Props) {
  const { item, range, appearance, onAppearance } = props;
  const bbox = item.bbox?.length === 6 ? item.bbox : undefined;
  const type = item.properties["pc:type"];

  return (
    <div className="view">
      <BackButton label={props.collection.title ?? "Flights"} onClick={props.onBack} />
      <p className="eyebrow">{item.properties.title?.replace(/ \d{4}-\d{2}-\d{2}$/, "")}</p>
      <h2>{longDate(startOf(item))}</h2>
      <p className="lead">
        {time(startOf(item))} to {time(endOf(item))} UTC ({duration(startOf(item), endOf(item))})
      </p>
      <Notice loading={props.loading} error={props.error} />

      <div className="stats">
        <Stat label="Points" value={compact(item.properties["pc:count"])} />
        <Stat label="Sensor" value={typeof type === "string" ? (SENSOR[type] ?? type) : "—"} />
        <Stat label="Top height" value={bbox ? `${(bbox[5]! / 1000).toFixed(1)} km` : "—"} />
        <Stat label="Tiles" value={String(Object.values(item.assets).find((a) => a["fcx:tile_count"])?.["fcx:tile_count"] ?? "—")} />
      </div>

      <section className="group">
        <div className="group-head">
          <h3>Display</h3>
          {props.customized && (
            <button type="button" className="text" onClick={props.onResetAppearance}>
              Reset
            </button>
          )}
        </div>
        {range && appearance.color ? (
          <>
            <RangeSlider
              label="Color range"
              unit={range.unit}
              min={range.dataMin}
              max={range.dataMax}
              low={appearance.color.min}
              high={appearance.color.max}
              onChange={(min, max) => onAppearance({ ...appearance, color: { ...appearance.color!, min, max } })}
            />
            <Slider
              label="Hide weaker than"
              unit={range.unit}
              min={range.dataMin}
              max={range.dataMax}
              value={appearance.threshold ?? range.dataMin}
              onChange={(threshold) => onAppearance({ ...appearance, threshold })}
            />
          </>
        ) : (
          <p className="muted">Colors are stored in each point of this lidar data.</p>
        )}
        <Slider
          label="Point size"
          min={1}
          max={8}
          step={1}
          value={appearance.pointSize}
          onChange={(pointSize) => onAppearance({ ...appearance, pointSize })}
        />
        <p className="muted small">Starting values come from the item&apos;s point cloud statistics.</p>
      </section>

      <SourceFiles item={item} onShowMetadata={props.onShowMetadata} />

      <footer className="view-footer">
        <button type="button" className="text" onClick={() => props.onShowMetadata(item)}>
          View metadata
        </button>
      </footer>
    </div>
  );
}

function Slider(props: {
  label: string;
  unit?: string | null;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (v: number) => void;
}) {
  const digits = props.step === 1 ? 0 : 1;
  return (
    <label className="control">
      <span className="control-label">
        {props.label}
        <span className="control-value">
          {props.value.toFixed(digits)} {props.unit}
        </span>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step ?? (props.max - props.min) / 200}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </label>
  );
}

function RangeSlider(props: {
  label: string;
  unit?: string;
  min: number;
  max: number;
  low: number;
  high: number;
  onChange: (low: number, high: number) => void;
}) {
  const step = (props.max - props.min) / 200;
  const pct = (v: number) => ((v - props.min) / (props.max - props.min || 1)) * 100;
  return (
    <div className="control">
      <span className="control-label">
        {props.label}
        <span className="control-value">
          {props.low.toFixed(0)} to {props.high.toFixed(0)} {props.unit}
        </span>
      </span>
      {/* One shared track; the fill spans only the chosen range. Two transparent inputs carry the handles. */}
      <div className="dual">
        <div className="dual-track" aria-hidden="true">
          <div className="dual-fill" style={{ left: `${pct(props.low)}%`, right: `${100 - pct(props.high)}%` }} />
        </div>
        <input
          type="range"
          aria-label="Color range minimum"
          // When the handles meet on the right half, the left handle must be on top to be draggable.
          style={{ zIndex: pct(props.low) > 50 ? 2 : 1 }}
          min={props.min}
          max={props.max}
          step={step}
          value={props.low}
          onChange={(e) => props.onChange(Math.min(Number(e.target.value), props.high - step), props.high)}
        />
        <input
          type="range"
          aria-label="Color range maximum"
          min={props.min}
          max={props.max}
          step={step}
          value={props.high}
          onChange={(e) => props.onChange(props.low, Math.max(Number(e.target.value), props.low + step))}
        />
      </div>
    </div>
  );
}

/** Follow `derived_from` links to the archived files this point cloud was made from. */
function SourceFiles({ item, onShowMetadata }: { item: Loaded<Item>; onShowMetadata: (v: unknown) => void }) {
  const links = linksByRel(item, "derived_from");
  const [state, setState] = useState<{ loading?: boolean; error?: string; files?: Loaded<Item>[] }>({});
  if (!links.length) return null;

  const load = async () => {
    setState({ loading: true });
    try {
      setState({ files: await Promise.all(links.map((l) => fetchJson<Item>(l.href, undefined, 45_000))) });
    } catch (e) {
      setState({ error: `The archive did not answer (${(e as Error).message}). Try again in a moment.` });
    }
  };

  return (
    <section className="group">
      <h3>Source data</h3>
      <p className="muted">
        Made from {links.length} archived instrument {links.length === 1 ? "file" : "files"}, linked from this item.
      </p>
      {!state.files && (
        <button type="button" className="secondary" onClick={load} disabled={state.loading}>
          {state.loading ? "Asking the archive…" : "Show source files"}
        </button>
      )}
      <Notice error={state.error} />
      {state.files && (
        <ul className="files">
          {state.files.map((f) => {
            const data = Object.values(f.assets).find((a) => a.roles?.includes("data") && a.href.startsWith("https"));
            const when = f.properties.start_datetime ?? f.properties.datetime;
            return (
              <li key={f.id}>
                <span className="file-name">{f.id}</span>
                <span className="file-meta">
                  {when ? `${clock(when)} UTC` : ""}
                  {data && (
                    <a href={data.href} target="_blank" rel="noreferrer" title="Requires a free Earthdata Login">
                      Download
                    </a>
                  )}
                  <button type="button" className="text" onClick={() => onShowMetadata(f)}>
                    Metadata
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
