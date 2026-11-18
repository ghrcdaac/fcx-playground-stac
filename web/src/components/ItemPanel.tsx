import { useEffect, useState } from "react";

import { fetchJson, linksByRel } from "../stac/client";
import { colorRange, findTilesetAsset, formatCount, timeSpan, type ColorRange } from "../stac/pointcloud";
import type { Item, Loaded } from "../stac/types";
import type { StyleOptions } from "../viewer/scene";
import { JsonButton, Section, Status, formatDate } from "./common";

interface Props {
  item: Loaded<Item>;
  loading?: string;
  error?: string;
  onPlayback: (on: boolean) => void;
  onStyle: (style: Omit<StyleOptions, "showUntilSeconds">) => void;
  onShowJson: (value: unknown) => void;
}

export function ItemPanel({ item, loading, error, onPlayback, onStyle, onShowJson }: Props) {
  const [playback, setPlayback] = useState(false);
  const range = colorRange(item);
  const span = timeSpan(item);
  const asset = findTilesetAsset(item);
  const [style, setStyle] = useState(() => initialStyle(range));

  useEffect(() => onStyle({ ...style, color: style.color }), [style, onStyle]);

  const setColor = (patch: Partial<ColorRange>) =>
    setStyle((s) => (s.color ? { ...s, color: { ...s.color, ...patch } } : s));

  return (
    <>
      <Section tag="Item" title={item.properties.title ?? item.id} actions={<JsonButton onClick={() => onShowJson(item)} />}>
        <dl className="facts">
          <dt>Flight time</dt>
          <dd>
            {formatDate(span?.start.toISOString())} → {formatDate(span?.end.toISOString()).slice(11)}
          </dd>
          <dt>Points</dt>
          <dd>
            {formatCount(item.properties["pc:count"])} <code>pc:count</code>
          </dd>
          <dt>Sensor type</dt>
          <dd>
            {item.properties["pc:type"]} <code>pc:type</code>
          </dd>
          <dt>Height range</dt>
          <dd>{item.bbox?.length === 6 ? `${km(item.bbox[2])} – ${km(item.bbox[5])} km` : "—"}</dd>
        </dl>
        <Status loading={loading} error={error} />
      </Section>

      <Section tag="Asset" title={asset ? asset[1].title ?? asset[0] : "No 3D asset"}>
        {asset ? (
          <p className="muted small break">
            <code>{asset[0]}</code> → {asset[1].href}
          </p>
        ) : (
          <p className="muted">This item has no 3D Tiles asset, so there is nothing to draw.</p>
        )}
        <div className="controls">
          {style.color && range ? (
            <>
              <p className="small">
                Color by <code>{range.property}</code> ({range.unit}). Starting values come from <code>pc:statistics</code>: color
                range mean ± 2σ, and returns weaker than the mean hidden.
              </p>
              <Slider label="Color min" unit={range.unit} min={range.dataMin} max={range.dataMax} value={style.color.min} onChange={(min) => setColor({ min })} />
              <Slider label="Color max" unit={range.unit} min={range.dataMin} max={range.dataMax} value={style.color.max} onChange={(max) => setColor({ max })} />
              <Slider label="Hide below" unit={range.unit} min={range.dataMin} max={range.dataMax} value={style.threshold ?? range.dataMin} onChange={(threshold) => setStyle((s) => ({ ...s, threshold }))} />
              <div className="ramp" aria-hidden="true" />
            </>
          ) : (
            <p className="small muted">Colors are stored in each point (no color property in this item).</p>
          )}
          <Slider label="Point size" min={1} max={8} step={1} value={style.pointSize} onChange={(pointSize) => setStyle((s) => ({ ...s, pointSize }))} />
          {span?.property && span.epoch && (
            <label className="toggle">
              <input type="checkbox" checked={playback} onChange={(e) => {
                  setPlayback(e.target.checked);
                  onPlayback(e.target.checked);
                }} />
              Replay the flight (points appear as they were measured)
            </label>
          )}
        </div>
      </Section>

      <SourceGranules item={item} onShowJson={onShowJson} />
    </>
  );
}

function initialStyle(range: ColorRange | undefined): Omit<StyleOptions, "showUntilSeconds"> {
  return { color: range, threshold: range?.average, pointSize: 3 };
}

const km = (meters: number | undefined) => (meters === undefined ? "?" : (meters / 1000).toFixed(1));

function Slider(props: {
  label: string;
  unit?: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="slider">
      <span>
        {props.label}: <strong>{props.value.toFixed(props.step === 1 ? 0 : 1)}</strong> {props.unit}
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

/** Follow `derived_from` links to the archived files this point cloud was made from. */
function SourceGranules({ item, onShowJson }: { item: Loaded<Item>; onShowJson: (v: unknown) => void }) {
  const links = linksByRel(item, "derived_from");
  const [state, setState] = useState<{ loading?: string; error?: string; sources?: Loaded<Item>[] }>({});

  if (!links.length) return null;
  const load = async () => {
    setState({ loading: "Asking the archive's STAC API (this can take 10–30 seconds)" });
    try {
      setState({ sources: await Promise.all(links.map((l) => fetchJson<Item>(l.href, undefined, 45_000))) });
    } catch (e) {
      setState({ error: `Archive lookup failed: ${(e as Error).message}. The API may be busy; try again.` });
    }
  };

  return (
    <Section tag="Provenance" title="Where this came from">
      <p className="small muted">
        This item has {links.length} <code>derived_from</code> link{links.length > 1 ? "s" : ""} to the original files in
        the data center&apos;s STAC API.
      </p>
      {!state.sources && (
        <button type="button" onClick={load} disabled={!!state.loading}>
          Look up source files
        </button>
      )}
      <Status loading={state.loading} error={state.error} />
      {state.sources && (
        <ul className="list">
          {state.sources.map((s) => {
            const data = Object.values(s.assets).find((a) => a.roles?.includes("data") && a.href.startsWith("https"));
            return (
              <li key={s.id} className="source">
                <strong className="break">{s.id}</strong>
                <span className="muted small">{formatDate(s.properties.datetime ?? s.properties.start_datetime)}</span>
                <span className="row-actions">
                  {data && (
                    <a href={data.href} target="_blank" rel="noreferrer" title="Needs a free Earthdata Login">
                      Download (login)
                    </a>
                  )}
                  <JsonButton onClick={() => onShowJson(s)} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
