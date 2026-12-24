import { useEffect, useState } from "react";
import { supabase } from "../lib/api";

type Event = { id: number; action: string; created_at: string; details: Record<string, unknown> };
const labels: Record<string, string> = {
  upload: "Uploaded", rename: "Renamed", move: "Moved", share: "Created share link",
  trash: "Moved to trash", restore: "Restored", permanent_delete: "Permanently deleted",
};

export default function ActivityHistory({ userId }: { userId: string }) {
  const [events, setEvents] = useState<Event[]>([]);
  const [action, setAction] = useState("");
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cursor, setCursor] = useState<number | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      setBusy(true);
      setError("");
      try {
        if (!supabase) throw new Error("Activity is unavailable.");
        let query = supabase.from("activity_logs").select("id,action,created_at,details")
          .eq("user_id", userId).order("id", { ascending: false }).limit(51);
        if (action) query = query.eq("action", action);
        if (cursor !== null) query = query.lt("id", cursor);
        const { data, error: failure } = await query;
        if (failure) throw failure;
        if (!active) return;
        const rows = (data ?? []) as Event[];
        setEvents((current) => cursor === null ? rows.slice(0, 50) : [...current, ...rows.slice(0, 50)]);
        setMore(rows.length > 50);
      } catch {
        if (active) setError("Activity could not be loaded. Please retry.");
      } finally {
        if (active) setBusy(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [userId, action, cursor, reload]);

  return <section className="section-block">
    <label className="select-control">Filter activity
      <select value={action} onChange={(event) => { setCursor(null); setAction(event.target.value); }}>
        <option value="">All actions</option>
        {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    {error && <p role="alert">{error} <button type="button" onClick={() => setReload((n) => n + 1)}>Retry</button></p>}
    {!busy && !error && !events.length && <p>No activity yet.</p>}
    <ul>{events.map((event) => <li key={event.id}>
      <strong>{labels[event.action] ?? event.action}</strong>
      {typeof event.details?.name === "string" && <> · {event.details.name}</>}
      {" · "}<time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString()}</time>
    </li>)}</ul>
    {busy && <p role="status">Loading activity…</p>}
    {more && <button className="button button--secondary" type="button" disabled={busy} onClick={() => setCursor(events.at(-1)?.id ?? null)}>Load more</button>}
  </section>;
}
