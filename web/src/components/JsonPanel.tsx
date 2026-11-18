/** Shows the raw STAC JSON so the audience can connect what they see to the metadata. */
export function JsonPanel({ value, onClose }: { value: unknown; onClose: () => void }) {
  const { selfHref, ...json } = value as Record<string, unknown> & { selfHref?: string };
  return (
    <aside className="json-panel" aria-label="STAC JSON">
      <header>
        <strong>STAC JSON</strong>
        {selfHref && (
          <a href={selfHref} target="_blank" rel="noreferrer" className="small break">
            {selfHref}
          </a>
        )}
        <button type="button" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <pre>{JSON.stringify(json, null, 2)}</pre>
    </aside>
  );
}
