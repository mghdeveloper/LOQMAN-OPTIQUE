"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BellRing, Check, Clock3, Search, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { dismissNotificationAction, markAllNotificationsReadAction, markNotificationReadAction } from "@/app/notification-actions";

type Notification = { id: string; type: string; title: string; message: string; href: string; createdAt: string; readAt: string | null };

export function NotificationCenter({ notifications }: { notifications: Notification[] }) {
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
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

  return <section className="management-table-panel notification-center">
    <div className="management-section-heading"><div><span className="eyebrow">PERSONAL INBOX</span><h2>Notifications</h2></div><div className="notification-header-actions"><span>{unreadCount} unread</span>{unreadCount > 0 && <button className="text-button" disabled={busyId === "all"} onClick={() => void markAllAsRead()}><Check size={14}/>{busyId === "all" ? "Saving..." : "Mark all read"}</button>}</div></div>
    {notice && <p className="notice" role="status">{notice}</p>}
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
