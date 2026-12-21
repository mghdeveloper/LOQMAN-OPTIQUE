"use client";

import Link from "next/link";
import {
  LayoutDashboard, Building2, Package, Boxes, ArrowLeftRight, Truck,
  ShoppingCart, Users, Eye, ClipboardList, FlaskConical, CalendarDays,
  RotateCcw, WalletCards, Landmark, UsersRound, BarChart3, Bell,
  ShieldCheck, Settings, LogOut, Warehouse, BadgeDollarSign, Target,
  Megaphone, ShieldAlert, Workflow, Headset, FileText
} from "lucide-react";
import { GlobalSearch } from "@/components/global-search";
import { logoutAction } from "@/app/actions";
import { LanguageSwitcher, useI18n } from "@/components/language-provider";

const nav = [
  { title: "Overview", items: [["Dashboard","/dashboard",LayoutDashboard],["Notifications","/notifications",Bell]] },
  { title: "Operations", items: [["Branches","/branches",Building2],["Products","/products",Package],["Warehouses","/warehouses",Warehouse],["Inventory","/inventory",Boxes],["Stock Transfers","/transfers",ArrowLeftRight],["Suppliers","/suppliers",Truck],["Purchasing","/purchasing",ShoppingCart],["Logistics","/logistics",Truck]] },
  { title: "Optical Sales", items: [["Customers","/customers",Users],["Prescriptions","/prescriptions",Eye],["Point of Sale","/pos",ClipboardList],["Sales Dashboard","/sales-dashboard",BarChart3],["Invoice Management","/invoices",FileText],["Customer Orders","/orders",ClipboardList],["Laboratory","/laboratory",FlaskConical],["Appointments","/appointments",CalendarDays],["Returns & Warranty","/returns",RotateCcw],["Insurance Requests","/insurance",ShieldCheck],["Customer Support","/customer-support",Headset]] },
  { title: "Customer Engagement", items: [["Marketing & Loyalty","/marketing-loyalty",Megaphone]] },
  { title: "Management", items: [["Finance","/finance",WalletCards],["Bank Accounts","/bank-accounts",Landmark],["Budgets","/budgets",BadgeDollarSign],["Accounting","/accounting",Landmark],["Human Resources","/hr",UsersRound],["Targets & Commissions","/targets-commissions",Target],["Reports","/reports",BarChart3]] },
  { title: "Administration", items: [["Initial Setup","/setup",Settings],["Users & Roles","/users",ShieldCheck],["Account Requests","/account-requests",Users],["Audit Center","/audit-center",ShieldAlert],["Workflow Center","/workflow-center",Workflow],["System Settings","/settings",Settings]] },
] as const;

const navPermissions: Record<string, string> = {
  "/dashboard": "view_dashboard", "/notifications": "view_notifications",
  "/branches": "view_branches", "/products": "view_products", "/inventory": "view_inventory",
  "/transfers": "transfer_inventory", "/suppliers": "view_suppliers", "/purchasing": "view_purchasing",
  "/customers": "view_customers", "/prescriptions": "view_prescriptions", "/pos": "view_sales", "/invoices": "view_sales", "/sales-dashboard": "view_sales",
  "/orders": "view_orders", "/laboratory": "view_lab_jobs", "/appointments": "manage_appointments",
  "/returns": "manage_returns", "/finance": "view_finances", "/accounting": "view_finances",
  "/hr": "manage_employees", "/reports": "view_reports", "/users": "manage_roles", "/bank-accounts": "manage_bank_accounts",
  "/account-requests": "approve_account_requests", "/settings": "manage_company_settings",
  "/setup": "manage_company_settings",
  "/warehouses": "view_warehouses", "/budgets": "view_budgets",
  "/targets-commissions": "view_targets_commissions", "/marketing-loyalty": "view_marketing_loyalty",
  "/logistics": "view_logistics", "/audit-center": "view_audit_logs",
  "/workflow-center": "view_workflows", "/customer-support": "view_customer_support",
  "/insurance": "view_insurance_requests",
};

export function AppShell({ children, userName, roleName, permissions, roles }: { children: React.ReactNode; userName: string; roleName: string; permissions: string[]; roles: string[] }) {
  const { t } = useI18n();
  const initials = userName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const canSeeAll = roles.includes("Super Administrator");
  const canSeeNotifications = canSeeAll || permissions.includes("view_notifications");
  return (
    <div className="erp-shell">
      <aside className="erp-sidebar">
        <div className="brand"><div className="brand-mark">LO</div><div><div className="brand-name">LOQMAN OPTIQUE</div><div className="brand-sub">ENTERPRISE ERP</div></div></div>
        {nav.map((section) => {
          const visibleItems = section.items.filter(([, href]) => canSeeAll || permissions.includes(navPermissions[href]) || (href === "/insurance" && permissions.includes("manage_insurance_requests")));
          if (!visibleItems.length) return null;
          return (
          <div key={section.title}>
            <div className="nav-section">{t(section.title)}</div>
            {visibleItems.map(([label, href, Icon]) => (
              <Link key={href} href={href} className="nav-link"><Icon size={17} /><span>{t(label)}</span></Link>
            ))}
          </div>
        );})}
      </aside>
      <main className="erp-main">
        <header className="topbar">
          <GlobalSearch/>
          <div className="top-spacer" />
          <div className="branch-context"><Building2 size={15}/><span>LOQMAN OPTIQUE</span></div>
          <LanguageSwitcher/>
          {canSeeNotifications && <Link className="icon-button" href="/notifications" aria-label="Notifications"><Bell size={17}/></Link>}
          <div className="profile-context"><div className="avatar">{initials}</div><div className="profile-copy"><strong>{userName}</strong><span>{roleName}</span></div></div>
          <form action={logoutAction}><button className="icon-button" aria-label="Sign out" title="Sign out"><LogOut size={16}/></button></form>
        </header>
        {children}
      </main>
    </div>
  );
}
