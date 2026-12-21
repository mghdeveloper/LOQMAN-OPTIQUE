"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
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
import { canAccessNavigationPath, getAccessibleNavigationPaths } from "@/lib/erp-navigation";

const nav = [
  { title: "Overview", items: [["Dashboard","/dashboard",LayoutDashboard],["Notifications","/notifications",Bell]] },
  { title: "Operations", items: [["Branches","/branches",Building2],["Products","/products",Package],["Warehouses","/warehouses",Warehouse],["Inventory","/inventory",Boxes],["Stock Transfers","/transfers",ArrowLeftRight],["Suppliers","/suppliers",Truck],["Purchasing","/purchasing",ShoppingCart],["Logistics","/logistics",Truck]] },
  { title: "Optical Sales", items: [["Customers","/customers",Users],["Prescriptions","/prescriptions",Eye],["Point of Sale","/pos",ClipboardList],["Sales Dashboard","/sales-dashboard",BarChart3],["Invoice Management","/invoices",FileText],["Customer Orders","/orders",ClipboardList],["Laboratory","/laboratory",FlaskConical],["Appointments","/appointments",CalendarDays],["Returns & Warranty","/returns",RotateCcw],["Insurance Requests","/insurance",ShieldCheck],["Customer Support","/customer-support",Headset]] },
  { title: "Customer Engagement", items: [["Marketing & Loyalty","/marketing-loyalty",Megaphone]] },
  { title: "Management", items: [["Finance","/finance",WalletCards],["Bank Accounts","/bank-accounts",Landmark],["Budgets","/budgets",BadgeDollarSign],["Accounting","/accounting",Landmark],["Human Resources","/hr",UsersRound],["Targets & Commissions","/targets-commissions",Target],["Reports","/reports",BarChart3]] },
  { title: "Administration", items: [["Initial Setup","/setup",Settings],["Users & Roles","/users",ShieldCheck],["Account Requests","/account-requests",Users],["Audit Center","/audit-center",ShieldAlert],["Workflow Center","/workflow-center",Workflow],["System Settings","/settings",Settings]] },
] as const;

function RouteProgress() {
  const pathname = usePathname();
  const [targetPath, setTargetPath] = useState<string | null>(null);
  const loading = targetPath !== null && targetPath !== pathname;
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const start = (destinationPath: string) => {
      setTargetPath(destinationPath);
      if (timeout.current) clearTimeout(timeout.current);
      timeout.current = setTimeout(() => {
        timeout.current = null;
        setTargetPath(null);
      }, 15000);
    };
    const handleClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
      const destination = new URL(link.href, window.location.href);
      if (destination.origin !== window.location.origin || destination.pathname === pathname) return;
      start(destination.pathname);
    };
    const handleHistoryNavigation = () => start(window.location.pathname);

    document.addEventListener("click", handleClick, true);
    window.addEventListener("popstate", handleHistoryNavigation);
    return () => {
      document.removeEventListener("click", handleClick, true);
      window.removeEventListener("popstate", handleHistoryNavigation);
    };
  }, [pathname]);

  useEffect(() => {
    if (timeout.current) clearTimeout(timeout.current);
    timeout.current = null;
  }, [pathname]);

  return <div className={`route-progress${loading ? " is-loading" : ""}`} role={loading ? "progressbar" : undefined} aria-label={loading ? "Loading page" : undefined} aria-hidden={!loading}><span/></div>;
}

export function AppShell({ children, userName, roleName, permissions, roles }: { children: React.ReactNode; userName: string; roleName: string; permissions: string[]; roles: string[] }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const initials = userName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const canSeeAll = roles.includes("Super Administrator");
  const permissionSet = new Set(permissions);
  const visiblePaths = getAccessibleNavigationPaths(permissionSet, roles);
  const showSidebar = visiblePaths.length > 1;
  const canSeeNotifications = canSeeAll || permissions.some((permission) => ["view_notifications", "view_finances", "manage_payments"].includes(permission));
  return (
    <div className={`erp-shell${showSidebar ? "" : " without-sidebar"}`}>
      <RouteProgress/>
      {showSidebar && <aside className="erp-sidebar">
        <div className="brand"><div className="brand-mark">LO</div><div><div className="brand-name">LOQMAN OPTIQUE</div><div className="brand-sub">ENTERPRISE ERP</div></div></div>
        {nav.map((section) => {
          const visibleItems = section.items.filter(([, href]) => canAccessNavigationPath(href, permissionSet, roles));
          if (!visibleItems.length) return null;
          return (
          <div key={section.title}>
            <div className="nav-section">{t(section.title)}</div>
            {visibleItems.map(([label, href, Icon]) => (
              <Link key={href} href={href} className={`nav-link${pathname === href || pathname.startsWith(`${href}/`) ? " active" : ""}`} aria-current={pathname === href || pathname.startsWith(`${href}/`) ? "page" : undefined}><Icon size={17} /><span>{t(label)}</span></Link>
            ))}
          </div>
        );})}
      </aside>}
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
