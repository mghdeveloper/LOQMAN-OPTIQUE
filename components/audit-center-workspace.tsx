"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { SearchableSelect } from "@/components/searchable-select";
import { useI18n } from "@/components/language-provider";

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

function readableAction(action: string): string {
  return action
    .replace(/[._]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function readableEntity(entity: string): string {
  return entity
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function localizedMetadata(value: unknown, t: (message: string) => string): unknown {
  if (Array.isArray(value)) return value.map((item) => localizedMetadata(item, t));
  if (!value || typeof value !== "object") {
    return typeof value === "string" && /^[A-Z][A-Z0-9_]*$/.test(value)
      ? t(value.replaceAll("_", " "))
      : value;
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    t(key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ")),
    localizedMetadata(item, t),
  ]));
}

export function AuditCenterWorkspace({ entries }: { entries: AuditRow[] }) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState("");
  const [action, setAction] = useState("");
  const actions = useMemo(() => [...new Set(entries.map(({ action: entryAction }) => entryAction))].sort(), [entries]);
  const dateLocale = locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en-US";
  const filtered = useMemo(() => entries.filter((entry) => {
    const text = `${entry.action} ${entry.entity} ${entry.entityId ?? ""} ${entry.actor} ${entry.branch}`.toLocaleLowerCase();
    return (!action || entry.action === action) && text.includes(query.toLocaleLowerCase());
  }), [action, entries, query]);

  return <div className="audit-center-workspace">
    <div className="audit-summary"><div><strong>{entries.length}</strong><span>{t("latest audited events in your authorized scope")}</span></div><div><strong>{actions.length}</strong><span>{t("event types")}</span></div><div><strong>{entries.filter(({ actor }) => actor !== "System").length}</strong><span>{t("actor-attributed events")}</span></div></div>
    <div className="audit-filters">
      <label className="table-search"><Search size={15}/><input aria-label={t("Search audit log")} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Search action, actor, record or branch")}/></label>
      <SearchableSelect ariaLabel={t("Filter by audit action")} value={action} onChange={setAction} options={[{ value: "", label: t("All event types") }, ...actions.map((entryAction) => ({ value: entryAction, label: t(readableAction(entryAction)) }))]}/>
    </div>
    {filtered.length ? <div className="table-wrap"><table className="data-table audit-table">
      <thead><tr><th>{t("Activity")}</th><th>{t("Actor")}</th><th>{t("Record")}</th><th>{t("Branch")}</th><th>{t("When")}</th><th>{t("Details")}</th></tr></thead>
      <tbody>{filtered.map((entry) => <tr key={entry.id}>
        <td><span className="audit-action">{t(readableAction(entry.action))}</span></td>
        <td>{t(entry.actor)}</td>
        <td>{t(readableEntity(entry.entity))}{entry.entityId ? <small>{entry.entityId}</small> : null}</td>
        <td>{t(entry.branch)}</td>
        <td>{new Intl.DateTimeFormat(dateLocale, { dateStyle: "short", timeStyle: "medium" }).format(new Date(entry.createdAt))}</td>
        <td><details className="audit-details"><summary>{t("View")}</summary><pre>{entry.metadata == null ? t("No additional details.") : JSON.stringify(localizedMetadata(entry.metadata, t), null, 2)}</pre></details></td>
      </tr>)}</tbody>
    </table></div> : <div className="empty-state">{t("No audit events match your filters.")}</div>}
  </div>;
}
