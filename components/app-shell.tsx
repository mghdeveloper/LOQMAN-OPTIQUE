"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, Building2, Package, Boxes, ArrowLeftRight, Truck,
  ShoppingCart, Users, Eye, ClipboardList, FlaskConical, CalendarDays,
  RotateCcw, WalletCards, Landmark, UsersRound, BarChart3, Bell,
  ShieldCheck, Settings, LogOut, Warehouse, BadgeDollarSign, Target,
  Megaphone, ShieldAlert, Workflow, Headset, FileText, BookOpen, X, ChevronDown
} from "lucide-react";
import { GlobalSearch } from "@/components/global-search";
import { logoutAction } from "@/app/actions";
import { LanguageSwitcher, useI18n } from "@/components/language-provider";
import { canAccessNavigationPath, getAccessibleNavigationPaths } from "@/lib/erp-navigation";

const nav = [
  { title: "Overview", items: [["Dashboard","/dashboard",LayoutDashboard],["Daily Dataset","/dataset",ClipboardList],["My Workspace","/my-workspace",Workflow],["Notifications","/notifications",Bell]] },
  { title: "Operations", items: [["Branches","/branches",Building2],["Products","/products",Package],["Warehouses","/warehouses",Warehouse],["Inventory","/inventory",Boxes],["Stock Transfers","/transfers",ArrowLeftRight],["Suppliers","/suppliers",Truck],["Purchasing","/purchasing",ShoppingCart],["Logistics","/logistics",Truck]] },
  { title: "Optical Care", items: [["Customers","/customers",Users],["Prescriptions","/prescriptions",Eye],["Appointments","/appointments",CalendarDays],["Customer Orders","/orders",ClipboardList],["Laboratory","/laboratory",FlaskConical],["Returns & Warranty","/returns",RotateCcw],["Insurance Requests","/insurance",ShieldCheck],["Customer Support","/customer-support",Headset]] },
  { title: "Sales", items: [["Point of Sale","/pos",ClipboardList],["Sales Dashboard","/sales-dashboard",BarChart3],["Invoice Management","/invoices",FileText]] },
  { title: "Customer Engagement", items: [["Marketing & Loyalty","/marketing-loyalty",Megaphone]] },
  { title: "Management & Finance", items: [["Finance","/finance",WalletCards],["Bank Accounts","/bank-accounts",Landmark],["Budgets","/budgets",BadgeDollarSign],["Accounting","/accounting",Landmark],["Human Resources","/hr",UsersRound],["Targets & Commissions","/targets-commissions",Target],["Reports","/reports",BarChart3]] },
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

export function AppShell({ children, userName, roleName, permissions, roles, workspaceOnly = false }: { children: React.ReactNode; userName: string; roleName: string; permissions: string[]; roles: string[]; workspaceOnly?: boolean }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const [expandedSections, setExpandedSections] = useState<Set<string>>(() => {
    const activeSection = nav.find((section) => section.items.some(([, href]) => pathname === href || pathname.startsWith(`${href}/`)));
    return new Set([activeSection?.title ?? nav[0].title]);
  });
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [liveNotification, setLiveNotification] = useState<{ title: string; message: string; href: string } | null>(null);
  const notificationState = useRef({ initialized: false, latestId: "", latestCreatedAt: "" });
  const notificationToastTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initials = userName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const canSeeAll = roles.includes("Super Administrator");
  const permissionSet = new Set(permissions);
  const visiblePaths = workspaceOnly ? ["/my-workspace"] : getAccessibleNavigationPaths(permissionSet, roles);
  const showSidebar = visiblePaths.length > 1;
  const canSeeNotifications = !workspaceOnly && (canSeeAll || permissions.some((permission) => ["view_notifications", "view_finances", "manage_payments", "view_optical_workflow", "manage_optical_workflow", "dataset_view"].includes(permission)));

  useEffect(() => {
    if (!canSeeNotifications) return;
    let active = true;
    const refreshNotifications = async () => {
      try {
        const response = await fetch("/api/notifications/unread", { cache: "no-store" });
        if (!response.ok) throw new Error(`Notification refresh failed with status ${response.status}.`);
        const result = await response.json() as {
          unreadCount: number;
          browserNotificationsEnabled: boolean;
          latest: { id: string; title: string; message: string; href: string; createdAt: string } | null;
        };
        if (!active) return;
        setUnreadNotifications(result.unreadCount);
        if (!notificationState.current.initialized) {
          notificationState.current = {
            initialized: true,
            latestId: result.latest?.id ?? "",
            latestCreatedAt: result.latest?.createdAt ?? "",
          };
        } else if (result.latest && result.latest.id !== notificationState.current.latestId) {
          const isNewNotification = result.latest.createdAt > notificationState.current.latestCreatedAt;
          if (isNewNotification) {
            setLiveNotification(result.latest);
            if (result.browserNotificationsEnabled && "Notification" in window && window.Notification.permission === "granted") {
              const browserAlert = new window.Notification(result.latest.title, { body: result.latest.message, tag: `loqman-${result.latest.id}` });
              browserAlert.onclick = () => {
                window.focus();
                window.location.assign(result.latest?.href.startsWith("/") && !result.latest.href.startsWith("//") ? result.latest.href : "/notifications");
                browserAlert.close();
              };
            }
            if (notificationToastTimeout.current) clearTimeout(notificationToastTimeout.current);
            notificationToastTimeout.current = setTimeout(() => setLiveNotification(null), 12000);
          }
          notificationState.current = {
            initialized: true,
            latestId: result.latest.id,
            latestCreatedAt: isNewNotification ? result.latest.createdAt : notificationState.current.latestCreatedAt,
          };
        }
      } catch (error) {
        console.error("Could not refresh notification inbox.", error);
      }
    };
    void refreshNotifications();
    const interval = window.setInterval(() => void refreshNotifications(), 10000);
    window.addEventListener("focus", refreshNotifications);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshNotifications);
      if (notificationToastTimeout.current) clearTimeout(notificationToastTimeout.current);
    };
  }, [canSeeNotifications]);

  return (
    <div className={`erp-shell${showSidebar ? "" : " without-sidebar"}`}>
      <RouteProgress/>
      {showSidebar && <aside className="erp-sidebar">
        <div className="brand"><div className="brand-mark">LO</div><div><div className="brand-name">LOQMAN OPTIQUE</div><div className="brand-sub">ENTERPRISE ERP</div></div></div>
        <div className="nav-scroll">
          {nav.map((section) => {
            const visibleItems = section.items.filter(([, href]) => canAccessNavigationPath(href, permissionSet, roles));
            if (!visibleItems.length) return null;
            return (
            <details
              className="nav-group"
              key={section.title}
              open={expandedSections.has(section.title)}
              onToggle={(event) => {
                const isOpen = event.currentTarget.open;
                setExpandedSections((current) => {
                  const next = new Set(current);
                  if (isOpen) next.add(section.title);
                  else next.delete(section.title);
                  return next;
                });
              }}
            >
              <summary className="nav-section-toggle">
                <span>{t(section.title)}</span>
                <ChevronDown size={14} className="nav-section-chevron" aria-hidden="true"/>
              </summary>
              <div className="nav-group-links">
                {visibleItems.map(([label, href, Icon]) => (
                  <Link key={href} href={href} onClick={() => setExpandedSections((current) => new Set(current).add(section.title))} className={`nav-link${pathname === href || pathname.startsWith(`${href}/`) ? " active" : ""}`} aria-current={pathname === href || pathname.startsWith(`${href}/`) ? "page" : undefined}><Icon size={17} /><span>{t(label)}</span></Link>
                ))}
              </div>
            </details>
          );})}
        </div>
        {canAccessNavigationPath("/optical-guide", permissionSet, roles) && <div className="nav-guide-link">
          <Link href="/optical-guide" className={`nav-link${pathname === "/optical-guide" || pathname.startsWith("/optical-guide/") ? " active" : ""}`} aria-current={pathname === "/optical-guide" ? "page" : undefined}><BookOpen size={17}/><span>{t("General Guide")}</span></Link>
        </div>}
      </aside>}
      <main className="erp-main">
        <header className="topbar">
          {!workspaceOnly && <GlobalSearch/>}
          <div className="top-spacer" />
          <div className="branch-context"><Building2 size={15}/><span>LOQMAN OPTIQUE</span></div>
          <LanguageSwitcher/>
          {canSeeNotifications && <Link className="icon-button notification-bell-link" href="/notifications" aria-label={`Notifications${unreadNotifications ? `, ${unreadNotifications} unread` : ""}`}><Bell size={17}/>{unreadNotifications > 0 && <span className="notification-badge">{unreadNotifications > 9 ? "9+" : unreadNotifications}</span>}</Link>}
          <div className="profile-context"><div className="avatar">{initials}</div><div className="profile-copy"><strong>{userName}</strong><span>{roleName}</span></div></div>
          <form action={logoutAction}><button className="icon-button" aria-label="Sign out" title="Sign out"><LogOut size={16}/></button></form>
        </header>
        {children}
      </main>
      {liveNotification && <div className="live-notification-toast" role="status" aria-live="polite">
        <Bell size={17}/>
        <Link href={liveNotification.href.startsWith("/") && !liveNotification.href.startsWith("//") ? liveNotification.href : "/notifications"}>
          <strong>{liveNotification.title}</strong><span>{liveNotification.message}</span>
        </Link>
        <button type="button" className="live-notification-dismiss" aria-label="Dismiss notification alert" onClick={() => setLiveNotification(null)}><X size={15}/></button>
      </div>}
    </div>
  );
}
