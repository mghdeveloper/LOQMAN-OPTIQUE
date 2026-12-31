"use client";
import { LocalizedText } from "@/components/language-provider";

type Branch = { id: string; name: string; code: string };

export function DatasetBranchFilter({ branches, branchId, day }: { branches: Branch[]; branchId: string; day: string }) {
  return <div className="panel dataset-paper-meta dataset-shared-filter">
    <label><LocalizedText>Work date</LocalizedText><span className="dataset-readonly-date">{day}</span></label>
    <label><LocalizedText>Branch</LocalizedText>{branches.length > 1 ? <select value={branchId} onChange={(event) => {
      const url = new URL(window.location.href);
      url.searchParams.set("branchId", event.target.value);
      ["saved", "invoice", "expenseSaved", "updated", "removed", "duplicate"].forEach((key) => url.searchParams.delete(key));
      window.location.assign(url.toString());
    }} required>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name} · {branch.code}</option>)}</select> : <span className="dataset-readonly-date">{branches[0] ? `${branches[0].name} · ${branches[0].code}` : <LocalizedText>No linked branch</LocalizedText>}</span>}</label>
  </div>;
}
