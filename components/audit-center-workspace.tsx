"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { SearchableSelect } from "@/components/searchable-select";

type AuditRow = {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  actor: string;
  branch: string;
  createdAt: string;
  metadata: unknown;
};

export function AuditCenterWorkspace({ entries }: { entries: AuditRow[] }) {
  const [query, setQuery] = useState("");
  const [action, setAction] = useState("");
  const actions = useMemo(() => [...new Set(entries.map(({ action: entryAction }) => entryAction))].sort(), [entries]);
  const filtered = useMemo(() => entries.filter((entry) => {
    const text = `${entry.action} ${entry.entity} ${entry.entityId ?? ""} ${entry.actor} ${entry.branch}`.toLocaleLowerCase();
    return (!action || entry.action === action) && text.includes(query.toLocaleLowerCase());
  }), [action, entries, query]);

  return <div className="audit-center-workspace">
    <div className="audit-summary"><div><strong>{entries.length}</strong><span>latest audited events in your authorized scope</span></div><div><strong>{actions.length}</strong><span>event types</span></div><div><strong>{entries.filter(({ actor }) => actor !== "System").length}</strong><span>actor-attributed events</span></div></div>
    <div className="audit-filters">
      <label className="table-search"><Search size={15}/><input aria-label="Search audit log" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search action, actor, record or branch"/></label>
      <SearchableSelect ariaLabel="Filter by audit action" value={action} onChange={setAction} options={[{ value: "", label: "All event types" }, ...actions.map((entryAction) => ({ value: entryAction, label: entryAction.replaceAll(".", " ").replaceAll("_", " ") }))]}/>
    </div>
    {filtered.length ? <div className="table-wrap"><table className="data-table audit-table">
      <thead><tr><th>Activity</th><th>Actor</th><th>Record</th><th>Branch</th><th>When</th><th>Details</th></tr></thead>
      <tbody>{filtered.map((entry) => <tr key={entry.id}>
        <td><span className="audit-action">{entry.action.replaceAll(".", " ").replaceAll("_", " ")}</span></td>
        <td>{entry.actor}</td>
        <td>{entry.entity}{entry.entityId ? <small>{entry.entityId}</small> : null}</td>
        <td>{entry.branch}</td>
        <td>{new Date(entry.createdAt).toLocaleString()}</td>
        <td><details className="audit-details"><summary>View</summary><pre>{entry.metadata == null ? "No additional details." : JSON.stringify(entry.metadata, null, 2)}</pre></details></td>
      </tr>)}</tbody>
    </table></div> : <div className="empty-state">No audit events match your filters.</div>}
  </div>;
}
