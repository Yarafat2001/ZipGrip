import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRightLeft,
  Bell,
  CheckCircle2,
  ClipboardList,
  MessageSquare,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  createWorkCentreException,
  createWorkCentreHandover,
  createWorkCentreTask,
  decideWorkCentreHandover,
  fetchWorkCentreComments,
  fetchWorkCentreExceptions,
  fetchWorkCentreHandovers,
  fetchWorkCentreIntelligence,
  fetchWorkCentreNotifications,
  fetchWorkCentreSummary,
  fetchWorkCentreTasks,
  markWorkCentreNotificationRead,
  postWorkCentreComment,
  updateWorkCentreException,
  updateWorkCentreTaskStatus,
  type OpsExceptionDto,
  type OpsTaskDto,
} from "@/lib/api/workCentre";
import { cn, formatMoney } from "@/lib/utils";

type WorkView = "tasks" | "handovers" | "discussions" | "exceptions" | "intelligence";

export function WorkCentrePanel({
  tenantId,
  accessToken,
  userRole,
  onToast,
}: {
  tenantId: string;
  accessToken: string;
  userRole: string;
  onToast: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const [view, setView] = useState<WorkView>("tasks");
  const [taskScope, setTaskScope] = useState<"mine" | "department" | "all">("department");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDept, setTaskDept] = useState("operations");
  const [taskPriority, setTaskPriority] = useState<OpsTaskDto["priority"]>("normal");

  const [handoverDept, setHandoverDept] = useState("order_management");
  const [handoverLabel, setHandoverLabel] = useState("");
  const [handoverSummary, setHandoverSummary] = useState("");

  const [commentBody, setCommentBody] = useState("");
  const [commentEntity, setCommentEntity] = useState("ORDER-GENERAL");
  const [commentMention, setCommentMention] = useState("@operations");

  const [excType, setExcType] = useState("low_stock");
  const [excDept, setExcDept] = useState("operations");
  const [excPriority, setExcPriority] = useState<OpsExceptionDto["priority"]>("high");
  const [excReason, setExcReason] = useState("");

  const summaryQuery = useQuery({
    queryKey: ["wc-summary", tenantId],
    queryFn: () => fetchWorkCentreSummary(tenantId, accessToken),
  });

  const tasksQuery = useQuery({
    queryKey: ["wc-tasks", tenantId, taskScope],
    queryFn: () => fetchWorkCentreTasks(tenantId, accessToken, taskScope),
    enabled: view === "tasks",
  });

  const handoversQuery = useQuery({
    queryKey: ["wc-handovers", tenantId],
    queryFn: () => fetchWorkCentreHandovers(tenantId, accessToken),
    enabled: view === "handovers",
  });

  const commentsQuery = useQuery({
    queryKey: ["wc-comments", tenantId],
    queryFn: () => fetchWorkCentreComments(tenantId, accessToken),
    enabled: view === "discussions",
  });

  const notificationsQuery = useQuery({
    queryKey: ["wc-notifications", tenantId],
    queryFn: () => fetchWorkCentreNotifications(tenantId, accessToken),
    enabled: view === "discussions",
  });

  const exceptionsQuery = useQuery({
    queryKey: ["wc-exceptions", tenantId],
    queryFn: () => fetchWorkCentreExceptions(tenantId, accessToken),
    enabled: view === "exceptions",
  });

  const intelligenceQuery = useQuery({
    queryKey: ["wc-intelligence", tenantId],
    queryFn: () => fetchWorkCentreIntelligence(tenantId, accessToken),
    enabled: view === "intelligence",
  });

  const createTaskMut = useMutation({
    mutationFn: () =>
      createWorkCentreTask(tenantId, accessToken, {
        title: taskTitle.trim(),
        departmentId: taskDept,
        assignedRole: taskDept === "operations" ? "operations_inventory" : taskDept,
        priority: taskPriority,
      }),
    onSuccess: () => {
      setTaskTitle("");
      void queryClient.invalidateQueries({ queryKey: ["wc-tasks", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["wc-summary", tenantId] });
      onToast("Task created and routed");
    },
    onError: (err) => onToast(err instanceof Error ? err.message : "Could not create task"),
  });

  const taskStatusMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: OpsTaskDto["status"] }) =>
      updateWorkCentreTaskStatus(tenantId, accessToken, id, status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["wc-tasks", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["wc-summary", tenantId] });
      onToast("Task updated");
    },
    onError: (err) => onToast(err instanceof Error ? err.message : "Task transition blocked"),
  });

  const createHandoverMut = useMutation({
    mutationFn: () =>
      createWorkCentreHandover(tenantId, accessToken, {
        toDepartment: handoverDept,
        entityLabel: handoverLabel.trim(),
        summary: handoverSummary.trim(),
      }),
    onSuccess: () => {
      setHandoverLabel("");
      setHandoverSummary("");
      void queryClient.invalidateQueries({ queryKey: ["wc-handovers", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["wc-summary", tenantId] });
      onToast("Cross-department handover sent");
    },
  });

  const decideHandoverMut = useMutation({
    mutationFn: ({
      id,
      decision,
      reason,
    }: {
      id: string;
      decision: "accepted" | "rejected" | "escalated" | "resolved";
      reason?: string;
    }) => decideWorkCentreHandover(tenantId, accessToken, id, decision, reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["wc-handovers", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["wc-summary", tenantId] });
      onToast("Handover updated");
    },
    onError: (err) => onToast(err instanceof Error ? err.message : "Handover action failed"),
  });

  const postCommentMut = useMutation({
    mutationFn: () =>
      postWorkCentreComment(tenantId, accessToken, {
        entityType: "order",
        entityId: commentEntity.trim() || "HQ",
        body: commentBody.trim(),
        commentType: "cross_dept_request",
        mentions: commentMention.trim() ? [commentMention.trim()] : [],
      }),
    onSuccess: () => {
      setCommentBody("");
      void queryClient.invalidateQueries({ queryKey: ["wc-comments", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["wc-notifications", tenantId] });
      onToast("Discussion note posted");
    },
  });

  const readNotifMut = useMutation({
    mutationFn: (id: string) => markWorkCentreNotificationRead(tenantId, accessToken, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["wc-notifications", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["wc-summary", tenantId] });
    },
  });

  const createExcMut = useMutation({
    mutationFn: () =>
      createWorkCentreException(tenantId, accessToken, {
        exceptionType: excType,
        ownerDepartment: excDept,
        priority: excPriority,
        reason: excReason.trim(),
      }),
    onSuccess: () => {
      setExcReason("");
      void queryClient.invalidateQueries({ queryKey: ["wc-exceptions", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["wc-summary", tenantId] });
      onToast("Exception logged & owner notified");
    },
  });

  const updateExcMut = useMutation({
    mutationFn: ({ id, status, note }: { id: string; status: OpsExceptionDto["status"]; note?: string }) =>
      updateWorkCentreException(tenantId, accessToken, id, status, note),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["wc-exceptions", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["wc-summary", tenantId] });
      onToast("Exception updated");
    },
  });

  const sum = summaryQuery.data;

  return (
    <section className="space-y-5" data-testid="work-centre-panel">
      {/* Work Centre KPI Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">My Tasks</p>
          <p className="tabular mt-1 text-xl font-bold text-navy-deep">{sum?.myTaskCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">Department Tasks</p>
          <p className="tabular mt-1 text-xl font-bold text-navy-deep">{sum?.deptTaskCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">Pending Handovers</p>
          <p className="tabular mt-1 text-xl font-bold text-sky-800">{sum?.pendingHandoversCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">Unread Alerts</p>
          <p className="tabular mt-1 text-xl font-bold text-amber-800">{sum?.unreadNotificationsCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">Open Exceptions</p>
          <p className="tabular mt-1 text-xl font-bold text-danger">{sum?.openExceptionsCount ?? 0}</p>
        </div>
      </div>

      {/* Sub-view Switcher */}
      <div className="flex flex-wrap gap-2 border-b border-line pb-3">
        {(
          [
            { id: "tasks", label: "Tasks & Dependencies", icon: ClipboardList },
            { id: "handovers", label: "Handovers & Requests", icon: ArrowRightLeft },
            { id: "discussions", label: "Discussions & Notifications", icon: MessageSquare },
            { id: "exceptions", label: "Exceptions & Escalations", icon: AlertTriangle },
            { id: "intelligence", label: "Scorecards & Activity", icon: TrendingUp },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors",
                view === item.id
                  ? "border-navy bg-navy text-white"
                  : "border-line bg-surface text-navy-deep hover:bg-cream"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* 1. Tasks & Dependencies */}
      {view === "tasks" && (
        <div className="space-y-4">
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (taskTitle.trim().length >= 3) createTaskMut.mutate();
            }}
            className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-4"
          >
            <Input
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="New task or cross-dept action..."
              required
              className="sm:col-span-2"
            />
            <select
              value={taskDept}
              onChange={(e) => setTaskDept(e.target.value)}
              className="h-10 rounded-lg border border-line-strong bg-paper px-3 text-xs font-semibold text-navy-deep"
            >
              <option value="commercial">Commercial</option>
              <option value="marketing">Marketing</option>
              <option value="customer_service">Customer Service</option>
              <option value="order_management">Order Management</option>
              <option value="operations">Operations &amp; Warehouse</option>
              <option value="logistics">Logistics</option>
              <option value="finance">Finance</option>
            </select>
            <div className="flex gap-2">
              <select
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as OpsTaskDto["priority"])}
                className="h-10 rounded-lg border border-line-strong bg-paper px-2 text-xs font-semibold text-navy-deep"
              >
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
              <Button type="submit" variant="primary" size="sm" disabled={createTaskMut.isPending}>
                Assign
              </Button>
            </div>
          </form>

          <div className="flex gap-2">
            {(["department", "mine", ...(userRole === "owner" ? ["all"] : [])] as const).map((sc) => (
              <button
                key={sc}
                type="button"
                onClick={() => setTaskScope(sc as "mine" | "department" | "all")}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-semibold capitalize",
                  taskScope === sc ? "border-navy bg-navy text-white" : "border-line bg-surface text-navy-deep"
                )}
              >
                {sc}
              </button>
            ))}
          </div>

          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Task</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(tasksQuery.data?.tasks ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center text-xs text-secondary">
                    No tasks in this queue. Workflow events automatically create tasks here.
                  </TableCell>
                </TableRow>
              ) : (
                (tasksQuery.data?.tasks ?? []).map((t) => (
                  <TableRow key={t.id}>
                    <TableCell>
                      <div className="font-semibold text-navy-deep">{t.title}</div>
                      <div className="text-[11px] text-muted">{t.description || t.correlationId}</div>
                    </TableCell>
                    <TableCell className="text-xs capitalize">{t.departmentId.replace(/_/g, " ")}</TableCell>
                    <TableCell className="text-xs font-semibold uppercase">{t.priority}</TableCell>
                    <TableCell>
                      <span className="rounded-full border border-line bg-cream px-2.5 py-0.5 text-xs font-semibold">
                        {t.status.replace(/_/g, " ")}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      {t.status !== "completed" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          onClick={() => taskStatusMut.mutate({ id: t.id, status: "completed" })}
                        >
                          Complete
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {/* 2. Handovers & Cross-Department Requests */}
      {view === "handovers" && (
        <div className="space-y-4">
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (handoverLabel.trim()) createHandoverMut.mutate();
            }}
            className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-4"
          >
            <select
              value={handoverDept}
              onChange={(e) => setHandoverDept(e.target.value)}
              className="h-10 rounded-lg border border-line-strong bg-paper px-3 text-xs font-semibold text-navy-deep"
            >
              <option value="commercial">To: Commercial</option>
              <option value="marketing">To: Marketing</option>
              <option value="customer_service">To: Customer Service</option>
              <option value="order_management">To: Order Management</option>
              <option value="operations">To: Operations</option>
              <option value="logistics">To: Logistics</option>
              <option value="finance">To: Finance</option>
            </select>
            <Input
              value={handoverLabel}
              onChange={(e) => setHandoverLabel(e.target.value)}
              placeholder="Subject / Order / SKU"
              required
            />
            <Input
              value={handoverSummary}
              onChange={(e) => setHandoverSummary(e.target.value)}
              placeholder="Action requested..."
            />
            <Button type="submit" variant="primary" size="sm" disabled={createHandoverMut.isPending}>
              Send Handover
            </Button>
          </form>

          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Subject</TableHead>
                <TableHead>From → To</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Decision</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(handoversQuery.data?.handovers ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-6 text-center text-xs text-secondary">
                    No handovers in this queue yet. Send a cross-department handover above to coordinate work.
                  </TableCell>
                </TableRow>
              ) : (
                (handoversQuery.data?.handovers ?? []).map((h) => (
                  <TableRow key={h.id}>
                    <TableCell>
                      <div className="font-semibold text-navy-deep">{h.entityLabel}</div>
                      <div className="text-xs text-secondary">{h.summary}</div>
                    </TableCell>
                    <TableCell className="text-xs">
                      {h.fromDepartment} → {h.toDepartment}
                    </TableCell>
                    <TableCell>
                      <span className="rounded-full border border-line bg-cream px-2.5 py-0.5 text-xs font-semibold">
                        {h.status}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      {h.status === "pending" && (
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="primary"
                            onClick={() => decideHandoverMut.mutate({ id: h.id, decision: "accepted" })}
                          >
                            Accept
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              decideHandoverMut.mutate({
                                id: h.id,
                                decision: "rejected",
                                reason: "Clarification required before handover",
                              })
                            }
                          >
                            Reject
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {/* 3. Internal Discussions & Notifications */}
      {view === "discussions" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-line bg-surface p-4">
            <h3 className="font-sans text-sm font-semibold text-navy-deep">Internal Discussions &amp; @Mentions</h3>
            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                if (commentBody.trim()) postCommentMut.mutate();
              }}
              className="space-y-2"
            >
              <div className="grid grid-cols-2 gap-2">
                <Input value={commentEntity} onChange={(e) => setCommentEntity(e.target.value)} placeholder="Record ID (e.g. ZG-1001)" />
                <Input value={commentMention} onChange={(e) => setCommentMention(e.target.value)} placeholder="@department" />
              </div>
              <div className="flex gap-2">
                <Input value={commentBody} onChange={(e) => setCommentBody(e.target.value)} placeholder="Post internal comment or clarification..." required />
                <Button type="submit" variant="primary" size="sm">Post</Button>
              </div>
            </form>
            <div className="space-y-2 pt-2">
              {(commentsQuery.data?.comments ?? []).map((c) => (
                <div key={c.id} className="rounded-lg border border-line bg-paper p-3 text-xs">
                  <div className="flex justify-between font-semibold text-navy-deep">
                    <span>{c.authorName} ({c.authorDepartment})</span>
                    <span className="text-muted">{c.entityId}</span>
                  </div>
                  <p className="mt-1 text-secondary">{c.body}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-navy" />
              <h3 className="font-sans text-sm font-semibold text-navy-deep">Notifications</h3>
            </div>
            <div className="space-y-2">
              {(notificationsQuery.data?.notifications ?? []).map((n) => (
                <div
                  key={n.id}
                  className={cn(
                    "flex items-start justify-between gap-2 rounded-lg border p-3 text-xs",
                    n.readAtUtc ? "border-line bg-paper opacity-75" : "border-navy/30 bg-cream/60"
                  )}
                >
                  <div>
                    <div className="font-semibold text-navy-deep">{n.title}</div>
                    <div className="mt-0.5 text-secondary">{n.message}</div>
                  </div>
                  {!n.readAtUtc && (
                    <Button type="button" size="sm" variant="outline" onClick={() => readNotifMut.mutate(n.id)}>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 4. Exceptions & Escalations (All 18 types) */}
      {view === "exceptions" && (
        <div className="space-y-4">
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (excReason.trim().length >= 4) createExcMut.mutate();
            }}
            className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-4"
          >
            <select
              value={excType}
              onChange={(e) => setExcType(e.target.value)}
              className="h-10 rounded-lg border border-line-strong bg-paper px-3 text-xs font-semibold text-navy-deep"
            >
              {(exceptionsQuery.data?.exceptionTypes ?? ["low_stock", "stockout", "failed_delivery", "cod_mismatch", "missed_sla"]).map((t) => (
                <option key={t} value={t}>
                  {t.replace(/_/g, " ")}
                </option>
              ))}
            </select>
            <select
              value={excDept}
              onChange={(e) => setExcDept(e.target.value)}
              className="h-10 rounded-lg border border-line-strong bg-paper px-3 text-xs font-semibold text-navy-deep"
            >
              <option value="commercial">Commercial</option>
              <option value="order_management">Order Management</option>
              <option value="operations">Operations</option>
              <option value="logistics">Logistics</option>
              <option value="finance">Finance</option>
            </select>
            <Input value={excReason} onChange={(e) => setExcReason(e.target.value)} placeholder="Exception reason & impact..." required />
            <div className="flex gap-2">
              <select
                value={excPriority}
                onChange={(e) => setExcPriority(e.target.value as OpsExceptionDto["priority"])}
                className="h-10 rounded-lg border border-line-strong bg-paper px-2 text-xs font-semibold text-navy-deep"
              >
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
              <Button type="submit" variant="primary" size="sm">Log</Button>
            </div>
          </form>

          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Type</TableHead>
                <TableHead>Owner Dept</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(exceptionsQuery.data?.exceptions ?? []).map((ex) => (
                <TableRow key={ex.id}>
                  <TableCell className="font-semibold capitalize text-navy-deep">
                    {ex.exceptionType.replace(/_/g, " ")}
                  </TableCell>
                  <TableCell className="text-xs capitalize">{ex.ownerDepartment}</TableCell>
                  <TableCell className="text-xs text-secondary">{ex.reason}</TableCell>
                  <TableCell>
                    <span className="rounded-full border border-line bg-cream px-2.5 py-0.5 text-xs font-semibold">
                      {ex.status}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    {ex.status !== "resolved" && (
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => updateExcMut.mutate({ id: ex.id, status: "escalated" })}
                        >
                          Escalate
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          onClick={() =>
                            updateExcMut.mutate({
                              id: ex.id,
                              status: "resolved",
                              note: "Resolved by operations",
                            })
                          }
                        >
                          Resolve
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* 5. Operational Intelligence & Activity History */}
      {view === "intelligence" && intelligenceQuery.data && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-line bg-surface p-4">
              <p className="kicker-editorial text-muted">Gross Margin %</p>
              <p className="tabular mt-1 text-xl font-bold text-emerald-700">{intelligenceQuery.data.kpis.grossMarginPct}%</p>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4">
              <p className="kicker-editorial text-muted">Net Profit</p>
              <p className="tabular mt-1 text-xl font-bold text-navy-deep">{formatMoney(intelligenceQuery.data.kpis.netProfit)}</p>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4">
              <p className="kicker-editorial text-muted">COD Outstanding</p>
              <p className="tabular mt-1 text-xl font-bold text-amber-800">{formatMoney(intelligenceQuery.data.kpis.codOutstanding)}</p>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4">
              <p className="kicker-editorial text-muted">Delivery Success</p>
              <p className="tabular mt-1 text-xl font-bold text-navy-deep">{intelligenceQuery.data.kpis.deliverySuccessPct}%</p>
            </div>
          </div>

          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Department Scorecard</TableHead>
                <TableHead className="text-right">Tasks (Done / Total)</TableHead>
                <TableHead className="text-right">SLA %</TableHead>
                <TableHead className="text-right">Open Exceptions</TableHead>
                <TableHead className="text-right">Pending Handovers</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {intelligenceQuery.data.departmentScorecards.map((sc) => (
                <TableRow key={sc.department}>
                  <TableCell className="font-semibold capitalize text-navy-deep">{sc.department.replace(/_/g, " ")}</TableCell>
                  <TableCell className="tabular text-right">{sc.completedTasks} / {sc.totalTasks}</TableCell>
                  <TableCell className="tabular text-right font-semibold">{sc.slaAdherencePct}%</TableCell>
                  <TableCell className="tabular text-right">{sc.openExceptions}</TableCell>
                  <TableCell className="tabular text-right">{sc.pendingHandovers}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}
