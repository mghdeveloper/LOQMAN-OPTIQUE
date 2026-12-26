"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BellRing, Check, Clock3, Search, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { dismissNotificationAction, markAllNotificationsReadAction, markNotificationReadAction, setNotificationPreferenceAction } from "@/app/notification-actions";

type Notification = { id: string; type: string; title: string; message: string; href: string; createdAt: string; readAt: string | null };

const configurableEvents = ["optical_workflow.stage_ready", "optical_workflow.stage_blocked", "optical_workflow.stage_assigned", "optical_workflow.stage_due_soon", "optical_workflow.stage_overdue", "optical_workflow.issue_reported", "optical_workflow.issue_assigned", "optical_workflow.branch_transfer_requested", "optical_workflow.branch_transfer_dispatched", "optical_workflow.branch_transfer_received", "optical_workflow.branch_transfer_return_required", "optical_workflow.branch_transfer_return_dispatched", "optical_workflow.branch_transfer_return_received", "optical_task.sla_escalated", "optical_task.assigned", "optical_task.reassigned", "optical_issue.created", "optical_issue.escalated", "optical_issue.verification_pending", "purchase_order.approved", "purchase_order.received", "insurance.status_changed", "laboratory.inspection_failed", "shipment.received", "optical_order.handover_available", "RECURRING_EXPENSE_DRAFT"];

export function NotificationCenter({ notifications, preferences, browserNotificationsEnabled }: { notifications: Notification[]; preferences: Record<string, boolean>; browserNotificationsEnabled: boolean }) {
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [eventPreferences, setEventPreferences] = useState(preferences);
  const [browserEnabled, setBrowserEnabled] = useState(browserNotificationsEnabled);
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission>("default");
  const router = useRouter();
  const unreadCount = notifications.filter((notification) => !notification.readAt).length;
  const types = [...new Set(notifications.map((notification) => notification.type))].sort();
  const visibleNotifications = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return notifications.filter((notification) =>
      (typeFilter === "all" || notification.type === typeFilter) &&
      (statusFilter === "all" || (statusFilter === "unread" ? !notification.readAt : Boolean(notification.readAt))) &&
      (!normalizedQuery || `${notification.title} ${notification.message}`.toLocaleLowerCase().includes(normalizedQuery)),
    );
  }, [notifications, query, statusFilter, typeFilter]);

  useEffect(() => {
    if (!("Notification" in window)) return;
    const timeout = window.setTimeout(() => setBrowserPermission(window.Notification.permission), 0);
    return () => window.clearTimeout(timeout);
  }, []);

  async function markAsRead(notificationId: string) {
    setBusyId(notificationId);
    setNotice("");
    try {
      const result = await markNotificationReadAction({ notificationId });
      setNotice(result.error ?? result.success ?? "");
      if (!result.error) router.refresh();
    } finally {
      setBusyId("");
    }
  }

  async function markAllAsRead() {
    setBusyId("all");
    setNotice("");
    try {
      const result = await markAllNotificationsReadAction();
      setNotice(result.success);
      router.refresh();
    } finally {
      setBusyId("");
    }
  }

  async function dismiss(notificationId: string) {
    setBusyId(notificationId);
    setNotice("");
    try {
      const result = await dismissNotificationAction({ notificationId });
      setNotice(result.error ?? result.success ?? "");
      if (!result.error) router.refresh();
    } finally {
      setBusyId("");
    }
  }

  async function togglePreference(eventType: string, enabled: boolean) {
    setBusyId(`preference:${eventType}`);
    setNotice("");
    try {
      const result = await setNotificationPreferenceAction({ eventType, enabled });
      setNotice(result.error ?? result.success ?? "");
      if (!result.error) setEventPreferences((current) => ({ ...current, [eventType]: enabled }));
    } finally {
      setBusyId("");
    }
  }

  async function enableBrowserNotifications() {
    setBusyId("browser"); setNotice("");
    try {
      if (typeof window === "undefined" || !("Notification" in window)) { setNotice("This browser does not support desktop notifications."); return; }
      if (!window.isSecureContext) { setNotice("Chrome notifications require HTTPS or localhost."); return; }
      const permission = await window.Notification.requestPermission();
      setBrowserPermission(permission);
      if (permission !== "granted") { setNotice(permission === "denied" ? "Chrome blocked notifications. Allow them in the site settings, then try again." : "Notification permission was not granted."); return; }
      const result = await setNotificationPreferenceAction({ eventType: "*", channel: "BROWSER", enabled: true });
      setNotice(result.error ?? "Chrome notifications are enabled while LOQMAN OPTIQUE is open.");
      if (!result.error) setBrowserEnabled(true);
    } finally { setBusyId(""); }
  }

  async function disableBrowserNotifications() {
    setBusyId("browser"); setNotice("");
    try {
      const result = await setNotificationPreferenceAction({ eventType: "*", channel: "BROWSER", enabled: false });
      setNotice(result.error ?? result.success ?? "");
      if (!result.error) setBrowserEnabled(false);
    } finally { setBusyId(""); }
  }

  return <section className="management-table-panel notification-center">
    <div className="management-section-heading"><div><span className="eyebrow">PERSONAL INBOX</span><h2>Notifications</h2></div><div className="notification-header-actions"><span>{unreadCount} unread</span>{browserEnabled && browserPermission === "granted" ? <button className="text-button" disabled={busyId === "browser"} onClick={() => void disableBrowserNotifications()}><BellRing size={14}/>Chrome alerts on · turn off</button> : <button className="text-button" disabled={busyId === "browser"} onClick={() => void enableBrowserNotifications()}><BellRing size={14}/>{browserPermission === "denied" ? "Chrome blocked · review site settings" : "Enable Chrome notifications"}</button>}{unreadCount > 0 && <button className="text-button" disabled={busyId === "all"} onClick={() => void markAllAsRead()}><Check size={14}/>{busyId === "all" ? "Saving..." : "Mark all read"}</button>}</div></div>
    {notice && <p className="notice" role="status">{notice}</p>}
    <details className="notification-preferences"><summary>Notification preferences</summary><p>Turn off event types you do not need. Critical assignments and security notifications can still be required by policy.</p><div>{configurableEvents.map((eventType) => <label key={eventType}><span>{eventType.replaceAll(".", " · ").replaceAll("_", " ")}</span><input type="checkbox" checked={eventPreferences[eventType] ?? true} disabled={busyId === `preference:${eventType}`} onChange={(event) => void togglePreference(eventType, event.target.checked)}/></label>)}</div></details>
    {!notifications.length ? <div className="empty-inline">You have no notifications. Scheduled finance drafts will appear here automatically.</div> : <>
      <div className="notification-filters">
        <label className="notification-search"><Search size={15}/><input aria-label="Search notifications" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search notifications"/></label>
        <select aria-label="Filter by notification type" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option value="all">All types</option>{types.map((type) => <option key={type} value={type}>{type.replaceAll("_", " ")}</option>)}</select>
        <select aria-label="Filter by read status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="unread">Unread</option><option value="read">Read</option></select>
      </div>
      {!visibleNotifications.length ? <div className="empty-inline">No notifications match these filters.</div> : <div className="notification-list">
      {visibleNotifications.map((notification) => {
        const href = notification.href.startsWith("/") && !notification.href.startsWith("//") ? notification.href : "/notifications";
        return <article className={`notification-item ${notification.readAt ? "read" : "unread"}`} key={notification.id}>
          <span className="notification-icon">{notification.readAt ? <Clock3 size={17}/> : <BellRing size={17}/>}</span>
          <div className="notification-copy"><strong>{notification.title}</strong><p>{notification.message}</p><small>{new Date(notification.createdAt).toLocaleString()}</small></div>
          <div className="notification-actions"><Link className="text-button" href={href}>Open</Link>{!notification.readAt && <button className="text-button" disabled={busyId === notification.id} onClick={() => void markAsRead(notification.id)}><Check size={14}/>{busyId === notification.id ? "Saving..." : "Mark read"}</button>}<button className="text-button notification-dismiss" aria-label="Dismiss notification" title="Dismiss notification" disabled={busyId === notification.id} onClick={() => void dismiss(notification.id)}><Trash2 size={14}/></button></div>
        </article>;
      })}
      </div>}
    </>}
  </section>;
}
