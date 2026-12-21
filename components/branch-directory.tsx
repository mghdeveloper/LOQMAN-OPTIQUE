"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowUpRight, Building2, MapPin, Search, UsersRound, Warehouse } from "lucide-react";

type BranchCard = {
  id: string;
  name: string;
  code: string;
  city: string;
  countryCode: string;
  address: string | null;
  phone: string | null;
  status: string;
  onboardingStatus: string;
  currencyCode: string;
  manager: string;
  employees: number;
  warehouses: number;
  stockUnits: number;
  inventoryValue: string;
  monthSales: string;
};

const money = (value: string) => `${new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(Number(value))} MAD`;

export function BranchDirectory({ branches }: { branches: BranchCard[] }) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return needle ? branches.filter((branch) => [branch.name,branch.code,branch.city,branch.manager].some((value) => value.toLocaleLowerCase().includes(needle))) : branches;
  }, [branches, query]);
  return (
    <div>
      <div className="branch-summary"><div><strong>{branches.length}</strong><span>active & inactive locations in scope</span></div><div><strong>{branches.reduce((sum, branch) => sum + branch.employees, 0)}</strong><span>assigned employees</span></div><div><strong>{branches.reduce((sum, branch) => sum + branch.warehouses, 0)}</strong><span>stock locations</span></div></div>
      <label className="table-search branch-search"><Search size={15}/><input aria-label="Search branches" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search branch, city, code or manager"/></label>
      {filtered.length ? <div className="branch-grid">{filtered.map((branch) => <Link className="branch-card" href={`/branches/${branch.id}`} key={branch.id}>
        <div className="branch-card-head"><span className="branch-card-icon"><Building2 size={18}/></span><span className={`status ${branch.onboardingStatus === "ACTIVE" ? "active" : branch.onboardingStatus === "SUSPENDED" ? "danger" : "pending"}`}>{branch.onboardingStatus.replaceAll("_", " ")}</span></div>
        <div className="branch-name">{branch.name}</div><div className="branch-code">{branch.code} · {branch.city}, {branch.countryCode}</div>
        <div className="branch-manager"><UsersRound size={14}/><span>Manager</span><strong>{branch.manager}</strong></div>
        <div className="branch-stats"><div><span>MONTH SALES</span><strong>{money(branch.monthSales)}</strong></div><div><span>STOCK VALUE</span><strong>{money(branch.inventoryValue)}</strong></div></div>
        <div className="branch-footer"><span><Warehouse size={14}/>{branch.warehouses} warehouses</span><span><MapPin size={14}/>{branch.employees} employees</span><span>{branch.status}</span><ArrowUpRight size={15}/></div>
      </Link>)}</div> : <div className="empty-state">No branches match that search.</div>}
    </div>
  );
}
