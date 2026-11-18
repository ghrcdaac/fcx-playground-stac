import type { ReactNode } from "react";

/** A labeled section. The tag names the STAC concept the section shows. */
export function Section(props: { tag: string; title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="section">
      <header>
        <span className="tag">{props.tag}</span>
        <h2>{props.title}</h2>
        {props.actions}
      </header>
      {props.children}
    </section>
  );
}

export function Status(props: { loading?: string; error?: string }) {
  if (props.error) return <p className="status error" role="alert">{props.error}</p>;
  if (props.loading) return <p className="status">{props.loading}…</p>;
  return null;
}

export function formatDate(iso: string | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

export function JsonButton(props: { onClick: () => void }) {
  return (
    <button type="button" className="link" onClick={props.onClick} title="Show the STAC JSON behind this">
      {"{ } JSON"}
    </button>
  );
}
