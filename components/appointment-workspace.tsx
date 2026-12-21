"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, Check, Clock3, Plus, UserRound } from "lucide-react";
import { createAppointmentAction, rescheduleAppointmentAction, updateAppointmentStatusAction } from "@/app/optical-sales-actions";
import { SearchableSelect } from "@/components/searchable-select";

type Option = { id: string; label: string };
type Employee = Option & { branchId: string };
type Appointment = {
  id: string;
  type: string;
  status: string;
  startsAt: string;
  endsAt: string;
  notes: string | null;
  customerId: string;
  customer: string;
  branchId: string;
  branch: string;
  employeeId: string | null;
  employee: string | null;
};

const ranges = ["day", "week", "month"] as const;
type Range = typeof ranges[number];

export function AppointmentWorkspace({
  appointments,
  customers,
  branches,
  employees,
  canManage,
  now,
}: {
  appointments: Appointment[];
  customers: Option[];
  branches: Option[];
  employees: Employee[];
  canManage: boolean;
  now: string;
}) {
  const [range, setRange] = useState<Range>("week");
  const [anchorDate, setAnchorDate] = useState(() => now.slice(0, 10));
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const visible = useMemo(() => {
    const anchor = new Date(`${anchorDate}T00:00:00`);
    const start = new Date(anchor);
    const end = new Date(anchor);
    if (range === "day") end.setDate(end.getDate() + 1);
    if (range === "week") {
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
      end.setTime(start.getTime());
      end.setDate(end.getDate() + 7);
    }
    if (range === "month") {
      start.setDate(1);
      end.setMonth(start.getMonth() + 1, 1);
    }
    return appointments.filter((appointment) => {
      const date = new Date(appointment.startsAt);
      return date >= start && date < end;
    }).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }, [appointments, anchorDate, range]);

  async function run<T extends object>(action: (input: T) => Promise<{ error?: string; success?: string }>, input: T) {
    setBusy(true);
    setMessage("");
    try {
      const result = await action(input);
      setError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "Saved.");
      if (!result.error) router.refresh();
    } finally { setBusy(false); }
  }

  return <div className="appointment-workspace">
    <div className="appointment-toolbar">
      <div className="calendar-range">{ranges.map((value) => <button key={value} className={range === value ? "active" : ""} onClick={() => setRange(value)}>{value}</button>)}</div>
      <label className="date-filter">Starting date<input type="date" value={anchorDate} onChange={(event) => setAnchorDate(event.target.value)}/></label>
      {canManage && <button className="primary-button action-button" onClick={() => setCreating(!creating)}><Plus size={16}/>Book appointment</button>}
    </div>
    {message && <p className={error ? "form-error" : "form-success"} role={error ? "alert" : "status"}>{message}</p>}
    {creating && <AppointmentForm now={now} customers={customers} branches={branches} employees={employees} busy={busy} onCancel={() => setCreating(false)} onSave={(payload) => run(createAppointmentAction, payload)}/>}
    <div className="appointment-list">
      {visible.map((appointment) => <article className="appointment-card" key={appointment.id}>
        <div className="appointment-time"><strong>{new Date(appointment.startsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</strong><span>{new Date(appointment.endsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span><small>{new Date(appointment.startsAt).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}</small></div>
        <div className="appointment-main"><div className="appointment-title-row"><h3>{appointment.type}</h3><span className={`status-pill status-${appointment.status.toLowerCase()}`}>{appointment.status.replaceAll("_", " ")}</span></div><p><UserRound size={14}/>{appointment.customer} · {appointment.branch}{appointment.employee ? ` · ${appointment.employee}` : ""}</p>{appointment.notes && <span className="appointment-notes">{appointment.notes}</span>}</div>
        {canManage && !["COMPLETED", "CANCELLED", "NO_SHOW"].includes(appointment.status) && <div className="appointment-actions">
          <button className="text-button" onClick={() => setEditing(editing === appointment.id ? "" : appointment.id)}>Reschedule</button>
          {appointment.status === "BOOKED" && <button className="secondary-button action-button" disabled={busy} onClick={() => void run(updateAppointmentStatusAction, { appointmentId: appointment.id, status: "CONFIRMED" })}><Check size={14}/>Confirm</button>}
          {appointment.status === "CONFIRMED" && <button className="secondary-button action-button" disabled={busy} onClick={() => void run(updateAppointmentStatusAction, { appointmentId: appointment.id, status: "COMPLETED" })}>Complete</button>}
          <button className="text-button text-danger" disabled={busy} onClick={() => void run(updateAppointmentStatusAction, { appointmentId: appointment.id, status: "CANCELLED" })}>Cancel</button>
        </div>}
        {editing === appointment.id && <AppointmentForm now={now} appointment={appointment} customers={customers} branches={branches} employees={employees} busy={busy} onCancel={() => setEditing("")} onSave={(payload) => run(rescheduleAppointmentAction, { ...payload, appointmentId: appointment.id })}/>}
      </article>)}
      {!visible.length && <div className="empty-inline"><CalendarDays size={18}/>No appointments in this {range} view.</div>}
    </div>
  </div>;
}

function AppointmentForm({
  appointment,
  now,
  customers,
  branches,
  employees,
  busy,
  onCancel,
  onSave,
}: {
  appointment?: Appointment;
  now: string;
  customers: Option[];
  branches: Option[];
  employees: Employee[];
  busy: boolean;
  onCancel: () => void;
  onSave: (payload: { customerId: string; branchId: string; employeeId: string; type: string; startsAt: string; endsAt: string; notes: string }) => void;
}) {
  const defaultStart = appointment ? new Date(appointment.startsAt) : new Date(new Date(now).getTime() + 60 * 60 * 1000);
  defaultStart.setMinutes(Math.ceil(defaultStart.getMinutes() / 15) * 15, 0, 0);
  const defaultEnd = appointment ? new Date(appointment.endsAt) : new Date(defaultStart.getTime() + 30 * 60 * 1000);
  const asLocal = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const [branchId, setBranchId] = useState(appointment?.branchId ?? branches[0]?.id ?? "");
  const [customerId, setCustomerId] = useState(appointment?.customerId ?? "");
  const [employeeId, setEmployeeId] = useState(appointment?.employeeId ?? "");
  return <form className="appointment-form" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const startsAt = new Date(String(form.get("startsAt"))).toISOString();
    const endsAt = new Date(String(form.get("endsAt"))).toISOString();
    onSave({
      customerId,
      branchId,
      employeeId,
      type: appointment?.type ?? String(form.get("type") ?? ""),
      startsAt,
      endsAt,
      notes: String(form.get("notes") ?? ""),
    });
  }}>
    {!appointment && <><label>Customer<SearchableSelect ariaLabel="Customer" searchPlaceholder="Search customers" name="customerId" required value={customerId} options={customers.map((customer) => ({ value: customer.id, label: customer.label }))} onChange={setCustomerId}/></label><label>Branch<SearchableSelect ariaLabel="Branch" required value={branchId} options={branches.map((branch) => ({ value: branch.id, label: branch.label }))} onChange={setBranchId}/></label><label>Appointment type<SearchableSelect ariaLabel="Appointment type" name="type" defaultValue="Eye examination" options={["Eye examination", "Frame selection", "Glasses collection", "Repair / adjustment", "Follow-up", "Other"].map((type) => ({ value: type, label: type }))}/></label></>}
    <label>Start time<input type="datetime-local" name="startsAt" required defaultValue={asLocal(defaultStart)}/></label>
    <label>End time<input type="datetime-local" name="endsAt" required defaultValue={asLocal(defaultEnd)}/></label>
    <label>Assigned employee<SearchableSelect ariaLabel="Assigned employee" name="employeeId" placeholder="Unassigned" value={employeeId} options={[{ value: "", label: "Unassigned" }, ...employees.filter((employee) => employee.branchId === branchId).map((employee) => ({ value: employee.id, label: employee.label }))]} onChange={setEmployeeId}/></label>
    <label className="span-two">Notes<textarea name="notes" rows={2} defaultValue={appointment?.notes ?? ""}/></label>
    <div className="span-two form-actions"><button type="button" className="secondary-button" onClick={onCancel}>Cancel</button><button className="primary-button action-button" disabled={busy}><Clock3 size={15}/>{busy ? "Saving..." : appointment ? "Reschedule" : "Book appointment"}</button></div>
  </form>;
}
