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
  dueAt: string;
  assignee: string | null;
  department: string | null;
};

export function OpticalWorkflowTaskQueue({ tasks, now }: { tasks: OpticalWorkflowTask[]; now: string }) {
  const { locale } = useI18n();
  const nowTime = new Date(now).getTime();
  const overdueCount = tasks.filter((task) => new Date(task.dueAt).getTime() < nowTime).length;

  return <details className="optical-workflow-task-queue">
    <summary><LocalizedText>Workflow task queue</LocalizedText> · {tasks.length} · <LocalizedText>Overdue</LocalizedText> {overdueCount}</summary>
    {!tasks.length ? <p><LocalizedText>No due workflow tasks in your branch scope.</LocalizedText></p> : <div className="optical-workflow-task-list">
      {tasks.map((task) => {
        const dueDate = new Date(task.dueAt);
        const overdue = dueDate.getTime() < nowTime;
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
            <span className="workflow-task-due">
              <LocalizedText>{overdue ? "Overdue since" : "Due"}</LocalizedText> {dueDate.toLocaleDateString(locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en-US")}
            </span>
          </div>
        </article>;
      })}
    </div>}
  </details>;
}
