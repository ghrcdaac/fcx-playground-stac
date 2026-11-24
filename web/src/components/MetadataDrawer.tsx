import { useEffect, useState, type ReactNode } from "react";

/**
 * The raw STAC JSON in a side drawer, to connect what is on screen to the metadata.
 * Footprint coordinates are folded away by default; they are hundreds of lines of numbers
 * that would push the interesting parts (properties, assets, links) out of sight.
 */
export function MetadataDrawer({ value, onClose }: { value: unknown; onClose: () => void }) {
  const [showGeometry, setShowGeometry] = useState(false);
  const { selfHref, ...json } = value as Record<string, unknown> & { selfHref?: string };
  const geometry = json.geometry as { type?: string; coordinates?: unknown } | null | undefined;
  const display =
    geometry?.coordinates && !showGeometry
      ? { ...json, geometry: { type: geometry.type, coordinates: `… ${describe(geometry)} (hidden)` } }
      : json;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside className="drawer" aria-label="STAC metadata">
      <header>
        <div>
          <strong>STAC metadata</strong>
          <span className="drawer-sub">{String(json.type ?? "")} {String(json.id ?? "")}</span>
          {selfHref && (
            <a href={selfHref} target="_blank" rel="noreferrer">
              Open the JSON file
            </a>
          )}
        </div>
        <button type="button" className="icon" onClick={onClose} aria-label="Close" title="Close (Esc)">
          ✕
        </button>
      </header>
      {geometry?.coordinates !== undefined && (
        <label className="check drawer-toggle">
          <input type="checkbox" checked={showGeometry} onChange={(e) => setShowGeometry(e.target.checked)} />
          <span>Show footprint coordinates</span>
        </label>
      )}
      <pre className="json">{highlight(JSON.stringify(display, null, 2))}</pre>
    </aside>
  );
}

function describe(geometry: { type?: string; coordinates?: unknown }): string {
  const parts = Array.isArray(geometry.coordinates) ? geometry.coordinates.length : 0;
  return geometry.type === "MultiPolygon" ? `${parts} polygons` : `${parts} parts`;
}

/** Light syntax coloring: keys, strings, numbers. Built as React nodes, so nothing is injected as HTML. */
function highlight(text: string): ReactNode[] {
  const token = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g;
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(token)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] && m[2]) out.push(<span key={key++} className="j-key">{m[1]}</span>, m[2]);
    else if (m[1]) out.push(<span key={key++} className="j-str">{m[1]}</span>);
    else if (m[3]) out.push(<span key={key++} className="j-num">{m[3]}</span>);
    else out.push(<span key={key++} className="j-lit">{m[4]}</span>);
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}
