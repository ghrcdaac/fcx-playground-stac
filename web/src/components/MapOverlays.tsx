import type { Viewer } from "cesium";

import { clock, shortDate } from "../format";
import type { ColorRange } from "../stac/pointcloud";
import { useClock } from "../useGlobe";
import { flightClock } from "../viewer/scene";

/** Color legend for the point cloud, in the corner of the map. */
export function Legend({ range, label }: { range: ColorRange; label: string }) {
  return (
    <div className="legend card">
      <span className="legend-title">
        {label} ({range.unit})
      </span>
      <div className="legend-ramp" aria-hidden="true" />
      <div className="legend-scale">
        <span>{range.min.toFixed(0)}</span>
        <span>{((range.min + range.max) / 2).toFixed(0)}</span>
        <span>{range.max.toFixed(0)}</span>
      </div>
    </div>
  );
}

const SPEEDS = [30, 60, 120, 300, 600];

/** Play the flight: points appear as they were measured, and the aircraft flies the track. */
export function PlaybackBar(props: {
  viewer: Viewer;
  hasAircraft: boolean;
  following: boolean;
  onFollow: (on: boolean) => void;
}) {
  const { viewer } = props;
  const state = useClock(viewer);
  if (!state) return null;

  const stopMs = state.stop.getTime();
  const atEnd = state.current.getTime() >= stopMs - 1000;
  const seek = (ms: number) => flightClock.seek(viewer, new Date(ms));

  return (
    <div className="playback card" role="group" aria-label="Flight playback">
      <button
        type="button"
        className="play"
        onClick={() => flightClock.togglePlay(viewer)}
        aria-label={state.playing ? "Pause" : "Play flight"}
        title={state.playing ? "Pause" : "Play flight"}
      >
        {state.playing ? (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7 5h4v14H7zM13 5h4v14h-4z" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
        )}
      </button>
      <div className="timeline">
        <div className="time-row">
          <span className="now">{clock(state.current)} UTC</span>
          <span className="muted">{shortDate(state.current)}</span>
        </div>
        <input
          type="range"
          aria-label="Flight time"
          min={state.start.getTime()}
          max={stopMs}
          step={1000}
          value={state.current.getTime()}
          onChange={(e) => seek(Number(e.target.value))}
        />
      </div>
      <select
        aria-label="Playback speed"
        value={state.multiplier}
        onChange={(e) => flightClock.setSpeed(viewer, Number(e.target.value))}
      >
        {SPEEDS.map((s) => (
          <option key={s} value={s}>
            {s}×
          </option>
        ))}
      </select>
      {!atEnd && (
        <button type="button" className="text" onClick={() => seek(stopMs)} title="Show the whole flight">
          Show all
        </button>
      )}
      {props.hasAircraft && (
        <label className="check">
          <input type="checkbox" checked={props.following} onChange={(e) => props.onFollow(e.target.checked)} />
          <span>Follow aircraft</span>
        </label>
      )}
    </div>
  );
}

/** Raw STAC JSON in a side drawer, to connect what is on screen to the metadata. */
export function MetadataDrawer({ value, onClose }: { value: unknown; onClose: () => void }) {
  const { selfHref, ...json } = value as Record<string, unknown> & { selfHref?: string };
  return (
    <aside className="drawer" aria-label="STAC metadata">
      <header>
        <div>
          <strong>STAC metadata</strong>
          {selfHref && (
            <a href={selfHref} target="_blank" rel="noreferrer">
              {selfHref.split("/").slice(-2).join("/")}
            </a>
          )}
        </div>
        <button type="button" className="icon" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <pre>{JSON.stringify(json, null, 2)}</pre>
    </aside>
  );
}
