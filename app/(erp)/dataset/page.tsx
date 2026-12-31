import Link from "next/link";
import { ArrowRight, Boxes, ClipboardList, FileSpreadsheet, Glasses, Landmark, BarChart3 } from "lucide-react";
import { requireAnyPermission } from "@/lib/auth";

export const instant = false;
const modules = [
  { href: "/dataset/branch", title: "Branch sales and costs", description: "Enter customer invoices, payments, previous invoice payments and branch expenses.", icon: FileSpreadsheet, permissions: ["dataset_branch_entry", "dataset_reception_entry"] },
  { href: "/dataset/lens", title: "Lens company invoices", description: "Enter each invoice number, glasses company and glasses cost.", icon: Glasses, permissions: ["dataset_lens_entry"] },
  { href: "/dataset/network", title: "Daily invoice and payment details", description: "Enter invoice total, items sold, payment received and insurance status.", icon: Landmark, permissions: ["dataset_network_entry"] },
  { href: "/dataset/review", title: "Owner daily comparison", description: "Compare branch, reception and payment entries and see the daily net result.", icon: BarChart3, permissions: ["dataset_view"] },
  { href: "/dataset/stock-needed", title: "Stock needed by branch", description: "Group frame sales by branch and frame name to prepare refills.", icon: Boxes, permissions: ["dataset_view"] },
  { href: "/dataset/monthly", title: "Monthly glasses supplier comparison", description: "Compare employee glasses costs with reception entries and supplier statements.", icon: BarChart3, permissions: ["dataset_view"] },
];

export default async function DatasetPage() {
  const user = await requireAnyPermission(["dataset_branch_entry", "dataset_reception_entry", "dataset_lens_entry", "dataset_network_entry", "dataset_view"]);
  const allowed = (permission: string) => user.roles.includes("Super Administrator") || user.permissions.has(permission);
  const visible = modules.filter((item) => item.permissions.some(allowed));
  return <main className="workspace dataset-home">
    <div className="page-heading"><div><h1><ClipboardList size={21} style={{ verticalAlign: "-4px", marginRight: 8 }}/>Daily dataset</h1><p>Choose your paper register. Your access controls which tables appear here.</p></div></div>
    <div className="dataset-module-grid">{visible.map(({ href, title, description, icon: Icon }) => <Link className="panel dataset-module-card" href={href} key={href}><span className="dataset-module-icon"><Icon size={22}/></span><span className="dataset-module-copy"><strong>{title}</strong><small>{description}</small></span><ArrowRight size={18}/></Link>)}</div>
    {!visible.length && <div className="empty-state">No dataset station has been assigned to your account.</div>}
  </main>;
}
