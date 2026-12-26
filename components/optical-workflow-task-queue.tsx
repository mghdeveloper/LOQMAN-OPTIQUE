"use client";

import { LocalizedText, useI18n } from "@/components/language-provider";

export type OpticalWorkflowTask = {
  id: string;
  orderId: string;
  orderNumber: string;
  customer: string;
  branch: string;
  stageLabel: string;
  status: string;
  dueAt: string | null;
  assignee: string | null;
  department: string | null;
};

export function OpticalWorkflowTaskQueue({ tasks, now }: { tasks: OpticalWorkflowTask[]; now: string }) {
  const { locale } = useI18n();
  const nowTime = new Date(now).getTime();
  const overdueCount = tasks.filter((task) => task.dueAt && new Date(task.dueAt).getTime() < nowTime).length;
  const unassignedCount = tasks.filter((task) => !task.assignee && !task.department).length;

  return <details className="optical-workflow-task-queue">
    <summary><LocalizedText>Workflow task queue</LocalizedText> · {tasks.length} · <LocalizedText>Overdue</LocalizedText> {overdueCount} · <LocalizedText>Unassigned</LocalizedText> {unassignedCount}</summary>
    {!tasks.length ? <p><LocalizedText>No active workflow tasks in your branch scope.</LocalizedText></p> : <div className="optical-workflow-task-list">
      {tasks.map((task) => {
        const dueDate = task.dueAt ? new Date(task.dueAt) : null;
        const overdue = Boolean(dueDate && dueDate.getTime() < nowTime);
        return <article className={overdue ? "workflow-task-overdue" : ""} key={task.id}>
          <div>
            <a href={`/orders#optical-order-${task.orderId}`}><strong>{task.orderNumber}</strong></a>
            <span>{task.customer} · {task.branch}</span>
          </div>
          <div>
            <strong><LocalizedText>{task.stageLabel}</LocalizedText></strong>
            <span><LocalizedText>{task.status.replaceAll("_", " ")}</LocalizedText></span>
          </div>
          <div>
            <span>{task.assignee ?? task.department ?? <LocalizedText>Unassigned</LocalizedText>}</span>
            <span className="workflow-task-due">{dueDate ? <><LocalizedText>{overdue ? "Overdue since" : "Due"}</LocalizedText> {dueDate.toLocaleDateString(locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en-US")}</> : <LocalizedText>No deadline</LocalizedText>}</span>
          </div>
        </article>;
      })}
    </div>}
  </details>;
}
