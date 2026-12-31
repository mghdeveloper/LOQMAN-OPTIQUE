"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Copy, KeyRound, LockKeyhole, Save, Shield, UserRoundCheck, UserRoundX, X } from "lucide-react";
import {
  createPasswordResetLinkAction,
  createRoleAction,
  revokeUserSessionsAction,
  saveRolePermissionsAction,
  saveUserAccessPolicyAction,
} from "@/app/user-admin-actions";
import { transitionUserAccessAction } from "@/app/onboarding-actions";
import { SearchableSelect } from "@/components/searchable-select";
import { useI18n } from "@/components/language-provider";
import { permissionAreaKey, permissionLabelKey, resourceForPermission } from "@/lib/permission-i18n";

type Permission = { id: string; code: string; description: string | null };
type UserRow = {
  id: string;
  fullName: string;
  email: string;
  workspaceOnly: boolean;
  createdAt: string;
  phone: string | null;
  position: string;
  branch: string;
  branchIds: string[];
  branchNames: string[];
  roleIds: string[];
  roles: string[];
  status: string;
  onboardingStatus: string;
  overrides: { permissionId: string; granted: boolean }[];
  activeSessions: number;
  devices: { createdAt: string; userAgent: string | null }[];
  lastLoginAt: string | null;
  recentActivity: { action: string; createdAt: string }[];
  canManageAccount: boolean;
};
type RoleRow = { id: string; name: string; description: string | null; permissionIds: string[]; userCount: number };
type BranchOption = { id: string; name: string; city: string };
type ActionColumn = "view" | "create" | "edit" | "delete" | "approve" | "export";

const actionColumns: { id: ActionColumn; label: string }[] = [
  { id: "view", label: "View" }, { id: "create", label: "Create" }, { id: "edit", label: "Edit" },
  { id: "delete", label: "Delete" }, { id: "approve", label: "Approve" }, { id: "export", label: "Export" },
];
function actionFor(code: string): ActionColumn {
  if (code.startsWith("view_")) return "view";
  if (code.startsWith("create_") || code.startsWith("invite_")) return "create";
  if (code.startsWith("delete_")) return "delete";
  if (code.startsWith("approve_") || code === "customer_refunds") return "approve";
  if (code.startsWith("export_")) return "export";
  return "edit";
}

function groupPermissions(permissions: Permission[]) {
  const groups = new Map<string, Permission[]>();
  for (const permission of permissions) {
    const resource = resourceForPermission(permission.code);
    groups.set(resource, [...(groups.get(resource) ?? []), permission]);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function translatedPermissionLabel(code: string, t: (message: string) => string) {
  const key = permissionLabelKey(code);
  const translated = t(key);
  if (translated !== key) return translated;
  const humanized = code.replaceAll("_", " ");
  if (humanized.startsWith("workflow step ")) {
    const step = humanized.slice("workflow step ".length);
    return `Workflow step: ${step.charAt(0).toUpperCase()}${step.slice(1)}`;
  }
  return `${humanized.charAt(0).toUpperCase()}${humanized.slice(1)}`;
}

function translatedPermissionArea(area: string, t: (message: string) => string) {
  const key = permissionAreaKey(area);
  const translated = t(key);
  return translated === key ? area : translated;
}

function deviceLabel(userAgent: string | null) {
  if (!userAgent) return "Unknown device";
  const platform = /Windows/i.test(userAgent) ? "Windows" : /Android/i.test(userAgent) ? "Android" :
    /iPhone|iPad/i.test(userAgent) ? "iOS" : /Mac OS/i.test(userAgent) ? "macOS" : /Linux/i.test(userAgent) ? "Linux" : "Device";
  const browser = /Edg\//i.test(userAgent) ? "Edge" : /Firefox\//i.test(userAgent) ? "Firefox" :
    /Chrome\//i.test(userAgent) ? "Chrome" : /Safari\//i.test(userAgent) ? "Safari" : "Browser";
  return `${browser} on ${platform}`;
}

export function UserAccessManager({
  users, roles, permissions, branches, canManageOrganizationRoles, currentUserId, assignablePermissionIds, canEditOwnPermissions = false,
}: {
  users: UserRow[];
  roles: RoleRow[];
  permissions: Permission[];
  branches: BranchOption[];
  canManageOrganizationRoles: boolean;
  currentUserId: string;
  assignablePermissionIds: string[];
  canEditOwnPermissions?: boolean;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const roleLabel = (name: string) => {
    const key = `System role: ${name}`;
    const translated = t(key);
    return translated === key ? name : translated;
  };
  const [tab, setTab] = useState<"users" | "roles">("users");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState("");
  const [search, setSearch] = useState("");
  const [editingUser, setEditingUser] = useState("");
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [rolePermissionIds, setRolePermissionIds] = useState<string[]>([]);
  const [userRoleIds, setUserRoleIds] = useState<string[]>([]);
  const [userBranchIds, setUserBranchIds] = useState<string[]>([]);
  const [userOverrides, setUserOverrides] = useState<Record<string, boolean | null>>({});
  const [userFullName, setUserFullName] = useState("");
  const [userPhone, setUserPhone] = useState("");
  const [userPosition, setUserPosition] = useState("");
  const [userWorkspaceOnly, setUserWorkspaceOnly] = useState(false);
  const [showAllWorkspacePermissions, setShowAllWorkspacePermissions] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleDescription, setNewRoleDescription] = useState("");
  const [resetUrl, setResetUrl] = useState("");
  const groups = useMemo(() => groupPermissions(permissions), [permissions]);
  const workflowGroups = useMemo(
    () => groups.filter(([group]) => group === "Optical workflow steps"),
    [groups],
  );
  const visibleUserGroups = userWorkspaceOnly && !showAllWorkspacePermissions ? workflowGroups : groups;
  const selectedRole = roles.find((role) => role.id === selectedRoleId) ?? null;
  const filteredUsers = users.filter((user) =>
    `${user.fullName} ${user.email} ${user.position} ${user.branch} ${user.roles.join(" ")}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );

  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(""), 6000);
    return () => window.clearTimeout(timeout);
  }, [message]);

  function report(result: { error?: string; success?: string; resetUrl?: string }) {
    setFailed(Boolean(result.error));
    setMessage(result.error ?? result.success ?? "");
    if (result.resetUrl) setResetUrl(result.resetUrl);
    if (!result.error) router.refresh();
  }

  async function run(
    key: string,
    operation: () => Promise<{ error?: string; success?: string; resetUrl?: string }>,
    successMessage?: string,
  ) {
    setBusy(key);
    setMessage("");
    try {
      const result = await operation();
      report(successMessage && !result.error ? { ...result, success: successMessage } : result);
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "The administration action failed.");
    } finally {
      setBusy("");
    }
  }

  function editUser(user: UserRow) {
    if (editingUser === user.id) { setEditingUser(""); return; }
    setEditingUser(user.id);
    setUserRoleIds(user.roleIds);
    const visibleBranchIds = new Set(branches.map(({ id }) => id));
    setUserBranchIds(user.branchIds.filter((branchId) => visibleBranchIds.has(branchId)));
    setUserOverrides(Object.fromEntries(user.overrides.map(({ permissionId, granted }) => [permissionId, granted])));
    setUserFullName(user.fullName);
    setUserPhone(user.phone ?? "");
    setUserPosition(user.position);
    setUserWorkspaceOnly(user.workspaceOnly);
    setShowAllWorkspacePermissions(false);
  }

  function toggle(values: string[], id: string, update: (next: string[]) => void) {
    update(values.includes(id) ? values.filter((value) => value !== id) : [...values, id]);
  }

  async function transition(user: UserRow, action: "suspend" | "deactivate" | "reactivate") {
    if (action === "deactivate" && !window.confirm(`Deactivate ${user.fullName}'s account? Active sessions will be revoked.`)) return;
    await run(`${user.id}:${action}`, () => transitionUserAccessAction(user.id, action));
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Copied to clipboard.");
      setFailed(false);
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "Could not copy to clipboard.");
    }
  }

  return <div className="user-access-workspace">
    {message && typeof document !== "undefined" && createPortal(
      <div className={`user-access-toast${failed ? " user-access-toast-error" : ""}`} role={failed ? "alert" : "status"} aria-live={failed ? "assertive" : "polite"}>
        {failed ? <AlertTriangle size={18}/> : <CheckCircle2 size={18}/>}
        <span>{t(message)}</span>
        <button type="button" className="user-access-toast-dismiss" aria-label={t("Close")} onClick={() => setMessage("")}><X size={16}/></button>
      </div>,
      document.body,
    )}
    {resetUrl && <div className="activation-box"><div><strong>One-time password reset link</strong><p>Share securely; this link expires in one hour and can only be used once.</p><code>{resetUrl}</code></div><button className="secondary-button action-button" onClick={() => void copy(resetUrl)}><Copy size={14}/>Copy link</button></div>}
    <div className="admin-tabs" role="tablist" aria-label="Administration sections">
      <button type="button" className={tab === "users" ? "active" : ""} role="tab" aria-selected={tab === "users"} onClick={() => setTab("users")}><UserRoundCheck size={14}/>Users</button>
      {canManageOrganizationRoles && <button type="button" className={tab === "roles" ? "active" : ""} role="tab" aria-selected={tab === "roles"} onClick={() => setTab("roles")}><Shield size={14}/>Roles & permission matrix</button>}
      <Link href="/account-requests" className="secondary-button action-button"><LockKeyhole size={14}/>Account requests</Link>
    </div>
    {tab === "users" ? <>
      <div className="user-access-head"><div><strong>User accounts</strong><span>Active sessions, recent sign-in, assigned roles, branch scope, and account lifecycle.</span></div><label className="user-admin-search">Search users<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email, role, branch"/></label></div>
      {!filteredUsers.length && <div className="empty-state">No users match the current search or branch scope.</div>}
      <div className="user-access-list">{filteredUsers.map((user) => <article className="user-access-card" key={user.id}>
        <div className="user-access-avatar"><UserRoundCheck size={17}/></div>
        <div className="user-access-details">
          <strong>{user.fullName}</strong><span>{user.email} · {user.phone ?? "No phone"} · {user.position}</span>
          <small>{user.branchNames.join(", ") || user.branch} · {user.roles.map(roleLabel).join(", ") || "No role"} · {user.onboardingStatus.replaceAll("_", " ")}</small>
          <small>User ID {user.id} · Created {new Date(user.createdAt).toLocaleDateString()}</small>
          <small>{user.activeSessions} active session{user.activeSessions === 1 ? "" : "s"} · Last login {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : "Never"}</small>
          {!user.canManageAccount && <small className="scope-warning">This multi-branch account is managed by a group-wide administrator.</small>}
        </div>
        <span className={`status ${user.status === "ACTIVE" ? "active" : user.status === "SUSPENDED" ? "danger" : "neutral"}`}>{user.status}</span>
        <div className="user-access-actions">
          <button type="button" className="secondary-button action-button" aria-expanded={editingUser === user.id} disabled={busy !== "" || !user.canManageAccount || (user.id === currentUserId && !canEditOwnPermissions)} title={user.id === currentUserId && !canEditOwnPermissions ? t("You cannot edit your own profile or access policy. Ask another administrator.") : undefined} onClick={() => editUser(user)}><Shield size={13}/>{editingUser === user.id ? "Close access" : "Manage access"}</button>
          <button className="secondary-button action-button" disabled={busy !== "" || !user.canManageAccount || user.activeSessions === 0} onClick={() => void run(`${user.id}:sessions`, () => revokeUserSessionsAction(user.id))}><LockKeyhole size={13}/>End sessions</button>
          {user.status === "ACTIVE" && <button className="secondary-button action-button" disabled={busy !== "" || !user.canManageAccount} onClick={() => void run(`${user.id}:reset`, () => createPasswordResetLinkAction(user.id))}><KeyRound size={13}/>Reset password</button>}
          {user.status === "ACTIVE" && <button className="secondary-button action-button" disabled={busy !== "" || !user.canManageAccount} onClick={() => void transition(user, "suspend")}><LockKeyhole size={13}/>Suspend</button>}
          {user.status === "ACTIVE" && <button className="secondary-button action-button" disabled={busy !== "" || !user.canManageAccount} onClick={() => void transition(user, "deactivate")}><UserRoundX size={13}/>Deactivate</button>}
          {(user.status === "SUSPENDED" || user.onboardingStatus === "DEACTIVATED") && <button className="primary-button action-button" disabled={busy !== "" || !user.canManageAccount} onClick={() => void transition(user, "reactivate")}><UserRoundCheck size={13}/>Reactivate</button>}
        </div>
        {user.id === currentUserId && !canEditOwnPermissions && <small className="user-self-access-note">{t("You cannot edit your own profile or access policy. Ask another administrator.")}</small>}
        {user.id === currentUserId && canEditOwnPermissions && <small className="user-self-access-note">{t("The default administrator can edit permission overrides here. Profile, role, and branch access stay unchanged.")}</small>}
        {editingUser === user.id && <div className="user-policy-editor">
          <h3>Access policy · {user.fullName}</h3>
          {user.id !== currentUserId && <><div className="user-profile-edit">
            <label>Full name<input value={userFullName} onChange={(event) => setUserFullName(event.target.value)} maxLength={120} required/></label>
            <label>Phone<input value={userPhone} onChange={(event) => setUserPhone(event.target.value)} maxLength={32}/></label>
            <label>Position<input value={userPosition} onChange={(event) => setUserPosition(event.target.value)} maxLength={100} required/></label>
            <p>Email changes require identity verification and are not available in this access editor.</p>
          </div>
          <label className="admin-check user-workspace-only-toggle">
            <input type="checkbox" checked={userWorkspaceOnly} onChange={(event) => setUserWorkspaceOnly(event.target.checked)}/>
            <span><strong>Workspace-only account</strong><small>After sign-in, restrict page navigation to My Workspace. Requires a linked, active employee profile and optical workflow access.</small></span>
          </label></>}
          <div className="user-policy-columns">
            {user.id !== currentUserId && <fieldset><legend>Roles</legend>{roles.filter((role) => role.name !== "Super Administrator").map((role) => <label className="admin-check" key={role.id}><input type="checkbox" checked={userRoleIds.includes(role.id)} onChange={() => toggle(userRoleIds, role.id, setUserRoleIds)}/><span>{role.name}</span></label>)}</fieldset>}
            {user.id !== currentUserId && <fieldset><legend>Branch access</legend><small>Select one or more branches this account may access.</small>{branches.map((branch) => <label className="admin-check" key={branch.id}><input type="checkbox" checked={userBranchIds.includes(branch.id)} onChange={() => toggle(userBranchIds, branch.id, setUserBranchIds)}/><span>{branch.name} · {branch.city}</span></label>)}</fieldset>}
          </div>
          {user.id !== currentUserId && <div className="user-activity-grid">
            <section><strong>Active sessions / devices</strong>{user.devices.length ? user.devices.map((session, index) => <span key={`${session.createdAt}:${index}`}>{deviceLabel(session.userAgent)} · Since {new Date(session.createdAt).toLocaleString()}</span>) : <span>No active device sessions.</span>}</section>
            <section><strong>Recent activity</strong>{user.recentActivity.length ? user.recentActivity.map((activity, index) => <span key={`${activity.createdAt}:${index}`}>{activity.action.replaceAll(".", " ").replaceAll("_", " ")} · {new Date(activity.createdAt).toLocaleString()}</span>) : <span>No recorded activity.</span>}</section>
          </div>}
          <p className="permission-matrix-note">Overrides are applied after role permissions. Deny overrides remove role grants; direct grants cannot exceed your own permissions.</p>
          <div className="user-permission-tools">
            <button type="button" className="secondary-button action-button" disabled={busy !== "" || !assignablePermissionIds.length} onClick={() => setUserOverrides((current) => ({
              ...current,
              ...Object.fromEntries(assignablePermissionIds.map((permissionId) => [permissionId, true])),
            }))}><CheckCircle2 size={14}/>{t("Allow all permissions you can grant")}</button>
            {userWorkspaceOnly && <button type="button" className="secondary-button action-button" onClick={() => setShowAllWorkspacePermissions((value) => !value)}>
              {showAllWorkspacePermissions ? t("Show workflow permissions only") : t("Show all permissions")}
            </button>}
            <span>{userWorkspaceOnly && !showAllWorkspacePermissions ? t("Simplified view: showing only optical workflow step permissions for this workspace-only employee.") : t("Bulk grants remain limited to permissions your account is authorized to assign.")}</span>
          </div>
          {userWorkspaceOnly && !showAllWorkspacePermissions ? <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 10, marginTop: 10 }}>
            {(workflowGroups[0]?.[1] ?? []).map((permission) => <div className="user-override" key={permission.id} title={permission.description ?? permission.code} style={{ padding: 10, border: "1px solid var(--line)", borderRadius: 10, background: "#fff" }}>
              <strong style={{ display: "block", fontSize: 13 }}>{translatedPermissionLabel(permission.code, t)}</strong>
              {permission.description && <small style={{ display: "block", color: "#64748b", margin: "3px 0 8px" }}>{permission.description}</small>}
              <div role="group" aria-label={`${translatedPermissionLabel(permission.code, t)} override`}>
                <button type="button" aria-pressed={userOverrides[permission.id] === null || userOverrides[permission.id] === undefined} onClick={() => setUserOverrides((current) => ({ ...current, [permission.id]: null }))}>{t("Role")}</button>
                <button type="button" aria-pressed={userOverrides[permission.id] === true} onClick={() => setUserOverrides((current) => ({ ...current, [permission.id]: true }))}>{t("Allow")}</button>
                <button type="button" aria-pressed={userOverrides[permission.id] === false} onClick={() => setUserOverrides((current) => ({ ...current, [permission.id]: false }))}>{t("Deny")}</button>
              </div>
            </div>)}
          </div> : <PermissionMatrix groups={visibleUserGroups} mode="user" values={userOverrides} onOverride={(permissionId, value) => setUserOverrides((current) => ({ ...current, [permissionId]: value }))}/>}
          <div className="admin-save-row"><button type="button" className="primary-button action-button" disabled={busy !== ""} onClick={() => void run(`${user.id}:policy`, () => saveUserAccessPolicyAction({
            userId: user.id,
            fullName: userFullName,
            phone: userPhone,
            position: userPosition,
            workspaceOnly: userWorkspaceOnly,
            roleIds: userRoleIds,
            branchIds: userBranchIds,
            overrides: permissions.map(({ id }) => ({ permissionId: id, granted: userOverrides[id] ?? null })),
          }), "User access saved.")}><Save size={14}/>{busy === `${user.id}:policy` ? "Saving..." : "Save user access"}</button></div>
        </div>}
      </article>)}</div>
    </> : <>
      <div className="user-access-head"><div><strong>Role-based permissions</strong><span>Only permissions you hold can be granted. Super Administrator remains protected.</span></div></div>
      <form className="role-create-form" onSubmit={(event) => {
        event.preventDefault();
        void run("role:create", async () => {
          const result = await createRoleAction({ name: newRoleName, description: newRoleDescription });
          if (!result.error) { setNewRoleName(""); setNewRoleDescription(""); }
          return result;
        });
      }}>
        <label>New role name<input value={newRoleName} onChange={(event) => setNewRoleName(event.target.value)} maxLength={80} required placeholder="e.g. Optical Reviewer"/></label>
        <label>Description<input value={newRoleDescription} onChange={(event) => setNewRoleDescription(event.target.value)} maxLength={300} placeholder="What can this role do?"/></label>
        <button type="submit" className="primary-button action-button" disabled={busy !== ""}>Create role</button>
      </form>
      <div className="role-permission-toolbar">
        <label>Select role<SearchableSelect ariaLabel="Select role to configure" value={selectedRoleId} onChange={(roleId) => {
          setSelectedRoleId(roleId);
          setRolePermissionIds(roles.find((role) => role.id === roleId)?.permissionIds ?? []);
        }} options={roles.map((role) => ({ value: role.id, label: `${roleLabel(role.name)} · ${role.userCount} ${t("users")}` }))}/></label>
        {selectedRole && <span>{selectedRole.description || t("No role description")} · {selectedRole.userCount} {t("assigned users")}</span>}
      </div>
      {selectedRole && <div className="permission-matrix-wrap">
        {selectedRole.name === "Super Administrator" && <p className="notice">The Super Administrator role has full access and cannot be changed here.</p>}
        <PermissionMatrix groups={groups} mode="role" values={Object.fromEntries(rolePermissionIds.map((permissionId) => [permissionId, true]))} onGrant={(permissionId, granted) => setRolePermissionIds((current) => granted ? [...new Set([...current, permissionId])] : current.filter((value) => value !== permissionId))}/>
        <div className="admin-save-row"><button type="button" className="primary-button action-button" disabled={busy !== "" || selectedRole.name === "Super Administrator"} onClick={() => void run(`${selectedRole.id}:permissions`, () => saveRolePermissionsAction({ roleId: selectedRole.id, permissionIds: rolePermissionIds }))}><Save size={14}/>{busy === `${selectedRole.id}:permissions` ? "Saving..." : "Save role permissions"}</button></div>
      </div>}
    </>}
  </div>;
}

function PermissionMatrix({
  groups, mode, values, onGrant, onOverride,
}: {
  groups: [string, Permission[]][];
  mode: "role" | "user";
  values: Record<string, boolean | null>;
  onGrant?: (permissionId: string, granted: boolean) => void;
  onOverride?: (permissionId: string, value: boolean | null) => void;
}) {
  const { t } = useI18n();
  return <div className="permission-matrix-scroll"><table className="permission-matrix">
    <thead><tr><th>{t("Permission area")}</th>{actionColumns.map((column) => <th key={column.id}>{t(column.label)}</th>)}</tr></thead>
    <tbody>{groups.map(([group, entries]) => <tr key={group}>
      <th scope="row">{translatedPermissionArea(group, t)}</th>
      {actionColumns.map((column) => {
        const cellPermissions = entries.filter((permission) => actionFor(permission.code) === column.id);
        return <td key={column.id}>
        {cellPermissions.length ? cellPermissions.map((permission) => mode === "role"
          ? <label className="matrix-permission" key={permission.id} title={permission.description ?? permission.code}><input type="checkbox" checked={Boolean(values[permission.id])} onChange={(event) => onGrant?.(permission.id, event.target.checked)}/><span>{translatedPermissionLabel(permission.code, t)}</span></label>
          : <div className="user-override" key={permission.id} title={permission.description ?? permission.code}><span>{translatedPermissionLabel(permission.code, t)}</span><div role="group" aria-label={`${translatedPermissionLabel(permission.code, t)} override`}>
            <button type="button" aria-pressed={values[permission.id] === null || values[permission.id] === undefined} onClick={() => onOverride?.(permission.id, null)}>{t("Role")}</button>
            <button type="button" aria-pressed={values[permission.id] === true} onClick={() => onOverride?.(permission.id, true)}>{t("Allow")}</button>
            <button type="button" aria-pressed={values[permission.id] === false} onClick={() => onOverride?.(permission.id, false)}>{t("Deny")}</button>
          </div></div>) : <span className="matrix-empty">—</span>}
      </td>;
      })}
    </tr>)}</tbody>
  </table></div>;
}
