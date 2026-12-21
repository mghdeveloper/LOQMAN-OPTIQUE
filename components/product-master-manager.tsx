"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Archive, Pencil, Plus, Search, X } from "lucide-react";
import { changeProductMasterValueStatusAction, updateProductMasterValueAction } from "@/app/product-actions";
import type { ProductMasterDataKind } from "@prisma/client";
import { SearchableSelect } from "@/components/searchable-select";

type CatalogRecord = {
  id: string;
  target: "category" | "brand" | "option";
  kind: ProductMasterDataKind | null;
  name: string;
  nameAr: string | null;
  nameFr: string | null;
  description: string | null;
  isActive: boolean;
};

export function ProductMasterManager({ records }: { records: CatalogRecord[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<CatalogRecord | null>(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const filtered = useMemo(() => records.filter((record) =>
    (showInactive || record.isActive) &&
    (!kind || record.kind === kind) &&
    `${record.name} ${record.nameAr ?? ""} ${record.nameFr ?? ""}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  ), [kind, query, records, showInactive]);

  async function save(formData: FormData) {
    if (!editing) return;
    setBusy("save");
    setMessage("");
    try {
      const result = await updateProductMasterValueAction({
        target: editing.target,
        id: editing.id,
        name: String(formData.get("name") ?? ""),
        nameAr: String(formData.get("nameAr") ?? ""),
        nameFr: String(formData.get("nameFr") ?? ""),
        description: String(formData.get("description") ?? ""),
      });
      setFailed(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "");
      if (!result.error) {
        setEditing(null);
        router.refresh();
      }
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "Could not update the catalog value.");
    } finally {
      setBusy("");
    }
  }

  async function toggleActive(record: CatalogRecord) {
    if (record.isActive && !window.confirm(`Archive “${record.name}”? Existing products keep this value, but it can no longer be selected for new products.`)) return;
    setBusy(record.id);
    setMessage("");
    try {
      const result = await changeProductMasterValueStatusAction({ target: record.target, id: record.id, isActive: !record.isActive });
      setFailed(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "");
      if (!result.error) router.refresh();
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "Could not change catalog status.");
    } finally {
      setBusy("");
    }
  }

  return <>
    <button className="secondary-button action-button" type="button" onClick={() => setOpen(true)}><Pencil size={14}/>Manage catalog</button>
    {open && createPortal(<>
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !editing) setOpen(false); }}>
      <section className="modal-card product-master-manager" role="dialog" aria-modal="true" aria-labelledby="product-master-manager-title">
        <div className="modal-head"><div><h2 id="product-master-manager-title">Product master data</h2><p>Reusable categories, brands and technical dropdown values. Referenced values are archived, never deleted.</p></div><button className="icon-button" type="button" aria-label="Close catalog manager" onClick={() => setOpen(false)}><X size={16}/></button></div>
        <div className="product-master-toolbar"><label className="product-catalog-search"><Search size={14}/><input aria-label="Search catalog values" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search names"/></label><SearchableSelect ariaLabel="Filter catalog field" value={kind} options={[{ value: "", label: "All fields" }, ...[...new Set(records.map((record) => record.kind).filter((value): value is ProductMasterDataKind => Boolean(value)))].sort().map((optionKind) => ({ value: optionKind, label: optionKind.replaceAll("_", " ") }))]} onChange={setKind}/><label className="product-manager-archived"><input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)}/>Include archived</label></div>
        {message && <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{message}</p>}
        <div className="product-master-records">{filtered.map((record) => <article className={`product-master-record ${record.isActive ? "" : "inactive"}`} key={record.id}>
          <div><strong>{record.name}</strong><span>{record.target === "option" ? record.kind?.replaceAll("_", " ") : record.target}{record.nameAr ? ` · ${record.nameAr}` : ""}{record.nameFr ? ` · ${record.nameFr}` : ""}</span></div>
          <span className={`status ${record.isActive ? "active" : "neutral"}`}>{record.isActive ? "Active" : "Archived"}</span>
          <button type="button" className="icon-button" aria-label={`Edit ${record.name}`} onClick={() => setEditing(record)}><Pencil size={14}/></button>
          <button type="button" className="icon-button" aria-label={`${record.isActive ? "Archive" : "Activate"} ${record.name}`} disabled={busy !== ""} onClick={() => void toggleActive(record)}><Archive size={14}/></button>
        </article>)}
          {!filtered.length && <div className="empty-state">No catalog values match these filters.</div>}
        </div>
      </section>
    </div>
    {editing && <div className="modal-backdrop product-master-edit-backdrop"><section className="modal-card product-master-edit" role="dialog" aria-modal="true" aria-labelledby="product-master-edit-title">
      <div className="modal-head"><div><h2 id="product-master-edit-title">Edit catalog value</h2><p>{editing.kind?.replaceAll("_", " ") ?? editing.target}</p></div><button className="icon-button" type="button" aria-label="Close edit form" onClick={() => setEditing(null)}><X size={16}/></button></div>
      <form action={save}><div className="field"><label htmlFor="master-edit-name">Name</label><input id="master-edit-name" name="name" required maxLength={100} defaultValue={editing.name}/></div><div className="field"><label htmlFor="master-edit-ar">Arabic name</label><input id="master-edit-ar" name="nameAr" maxLength={100} defaultValue={editing.nameAr ?? ""}/></div><div className="field"><label htmlFor="master-edit-fr">French name</label><input id="master-edit-fr" name="nameFr" maxLength={100} defaultValue={editing.nameFr ?? ""}/></div>{editing.target === "option" && <div className="field"><label htmlFor="master-edit-description">Description</label><textarea id="master-edit-description" name="description" maxLength={400} defaultValue={editing.description ?? ""}/></div>}<div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setEditing(null)}>Cancel</button><button type="submit" className="primary-button action-button" disabled={busy === "save"}><Plus size={14}/>{busy === "save" ? "Saving..." : "Save changes"}</button></div></form>
    </section></div>}
    </>, document.body)}
  </>;
}
