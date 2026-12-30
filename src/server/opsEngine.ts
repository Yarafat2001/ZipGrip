import crypto from "node:crypto";

export const EXCEPTION_TYPES = [
  "supplier_delay",
  "cost_change",
  "low_stock",
  "stockout",
  "invalid_order",
  "duplicate_order",
  "customer_cancellation",
  "failed_payment",
  "damaged_goods",
  "stock_discrepancy",
  "failed_delivery",
  "rto",
  "return",
  "refund",
  "cod_mismatch",
  "bank_settlement_mismatch",
  "customer_complaint",
  "missed_sla",
] as const;

export type ExceptionType = (typeof EXCEPTION_TYPES)[number];
export type ExceptionPriority = "low" | "medium" | "high" | "critical";
export type ExceptionStatus = "open" | "investigating" | "escalated" | "resolved" | "closed";

export type TaskPriority = "low" | "normal" | "high" | "urgent";
export type TaskStatus = "todo" | "in_progress" | "blocked" | "in_review" | "completed" | "cancelled";

export type HandoverStatus = "pending" | "accepted" | "rejected" | "escalated" | "resolved";
export type CommentType =
  | "comment"
  | "clarification"
  | "cross_dept_request"
  | "handover_note"
  | "escalation"
  | "resolution";

export interface WorkflowDefinitionRecord {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  triggerEvent: string;
  conditions: Record<string, unknown>;
  responsibleDepartment: string;
  responsibleRole: string;
  requiredAction: string;
  slaMinutes: number;
  approvalRequired: boolean;
  successTransition: string;
  failureTransition: string;
  escalationRule: { afterMinutes: number; escalateToDepartment: string };
  active: boolean;
  createdAtUtc: string;
}

export interface WorkflowInstanceRecord {
  id: string;
  tenantId: string;
  definitionId: string;
  correlationId: string;
  entityType: string;
  entityId: string;
  currentStage: string;
  status: "running" | "waiting_approval" | "completed" | "failed" | "escalated";
  assignedDepartment: string;
  assignedUserId: string | null;
  deadlineAtUtc: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface OpsTaskRecord {
  id: string;
  tenantId: string;
  workflowInstanceId: string | null;
  correlationId: string;
  title: string;
  description: string;
  departmentId: string;
  assignedRole: string;
  assignedUserId: string | null;
  createdById: string;
  createdByName: string;
  entityType: string;
  entityId: string;
  priority: TaskPriority;
  status: TaskStatus;
  dependsOnTaskId: string | null;
  approvalRequired: boolean;
  deadlineAtUtc: string;
  completedAtUtc: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface OpsHandoverRecord {
  id: string;
  tenantId: string;
  correlationId: string;
  fromDepartment: string;
  fromUserId: string;
  fromUserName: string;
  toDepartment: string;
  toRole: string;
  toUserId: string | null;
  entityType: string;
  entityId: string;
  entityLabel: string;
  summary: string;
  status: HandoverStatus;
  rejectionReason: string;
  acceptedById: string | null;
  acceptedAtUtc: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface InternalCommentRecord {
  id: string;
  tenantId: string;
  entityType: string;
  entityId: string;
  authorId: string;
  authorName: string;
  authorRole: string;
  authorDepartment: string;
  body: string;
  commentType: CommentType;
  mentions: string[];
  attachments: Array<{ name: string; url: string }>;
  taskId: string | null;
  createdAtUtc: string;
}

export interface OpsNotificationRecord {
  id: string;
  tenantId: string;
  recipientUserId: string | null;
  recipientRole: string | null;
  recipientDepartment: string | null;
  correlationId: string;
  title: string;
  message: string;
  entityType: string;
  entityId: string;
  severity: "info" | "warning" | "urgent";
  readAtUtc: string | null;
  createdAtUtc: string;
}

export interface OpsExceptionRecord {
  id: string;
  tenantId: string;
  correlationId: string;
  exceptionType: ExceptionType;
  ownerDepartment: string;
  ownerUserId: string | null;
  priority: ExceptionPriority;
  status: ExceptionStatus;
  reason: string;
  resolutionNote: string;
  entityType: string;
  entityId: string;
  deadlineAtUtc: string;
  resolvedAtUtc: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface EventOutboxRecord {
  id: string;
  tenantId: string;
  eventType: string;
  correlationId: string;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  status: "pending" | "processing" | "processed" | "failed" | "dead_letter";
  attempts: number;
  maxAttempts: number;
  lastError: string;
  nextRetryAtUtc: string | null;
  processedAtUtc: string | null;
  createdAtUtc: string;
}

export interface EventConsumptionRecord {
  id: string;
  tenantId: string;
  eventId: string;
  consumerName: string;
  processedAtUtc: string;
}

export interface OpsAuditHook {
  tenantId: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: "user" | "product" | "order" | "zone" | "system";
  targetId: string;
  targetLabel: string;
  reason: string;
  metadata?: Record<string, unknown>;
}

const ROLE_TO_DEPARTMENT: Record<string, string> = {
  commercial_sourcing: "commercial",
  bd_marketing: "marketing",
  marketing: "marketing",
  customer_service: "customer_service",
  order_management: "order_management",
  operations_inventory: "operations",
  logistics: "logistics",
  logistics_finance: "logistics",
  finance: "finance",
  owner: "executive",
};

export function getDepartmentForRole(role: string): string {
  return ROLE_TO_DEPARTMENT[role] ?? "general";
}

function addMinutesIso(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

export function buildDefaultWorkflowDefinitions(tenantId: string): WorkflowDefinitionRecord[] {
  const now = new Date().toISOString();
  const defs: Array<Omit<WorkflowDefinitionRecord, "id" | "tenantId" | "createdAtUtc">> = [
    {
      code: "wf_product_approved",
      name: "Stage 1 → 2: Commercial Approval to Marketing Launch",
      triggerEvent: "product.approved",
      conditions: { offerReady: true },
      responsibleDepartment: "marketing",
      responsibleRole: "bd_marketing",
      requiredAction: "Create & launch campaign for commercially approved SKU",
      slaMinutes: 240,
      approvalRequired: false,
      successTransition: "campaign.activated",
      failureTransition: "exception.missed_sla",
      escalationRule: { afterMinutes: 360, escalateToDepartment: "executive" },
      active: true,
    },
    {
      code: "wf_campaign_activated",
      name: "Stage 2 → 3: Campaign Live to Customer Engagement",
      triggerEvent: "campaign.activated",
      conditions: { status: "Active" },
      responsibleDepartment: "customer_service",
      responsibleRole: "customer_service",
      requiredAction: "Monitor incoming campaign leads & prepare draft orders",
      slaMinutes: 60,
      approvalRequired: false,
      successTransition: "order.draft_created",
      failureTransition: "exception.missed_sla",
      escalationRule: { afterMinutes: 120, escalateToDepartment: "order_management" },
      active: true,
    },
    {
      code: "wf_order_verified",
      name: "Stage 4 → 5: Verified Order to Stock & Picking",
      triggerEvent: "order.verified",
      conditions: { verified: true },
      responsibleDepartment: "operations",
      responsibleRole: "operations_inventory",
      requiredAction: "Pick, QC & pack verified order before 18:00 Dhaka cutoff",
      slaMinutes: 90,
      approvalRequired: false,
      successTransition: "warehouse.picking_completed",
      failureTransition: "exception.stockout",
      escalationRule: { afterMinutes: 120, escalateToDepartment: "executive" },
      active: true,
    },
    {
      code: "wf_picking_completed",
      name: "Stage 5: Picking to Quality Control",
      triggerEvent: "warehouse.picking_completed",
      conditions: {},
      responsibleDepartment: "operations",
      responsibleRole: "operations_inventory",
      requiredAction: "Complete QC inspection & hand over to packing",
      slaMinutes: 45,
      approvalRequired: false,
      successTransition: "warehouse.packing_completed",
      failureTransition: "exception.damaged_goods",
      escalationRule: { afterMinutes: 60, escalateToDepartment: "operations" },
      active: true,
    },
    {
      code: "wf_packing_completed",
      name: "Stage 5 → 6A: Packing to Courier Dispatch Handover",
      triggerEvent: "warehouse.packing_completed",
      conditions: {},
      responsibleDepartment: "logistics",
      responsibleRole: "logistics",
      requiredAction: "Accept outbound parcel handover & book Dhaka zone courier",
      slaMinutes: 60,
      approvalRequired: false,
      successTransition: "logistics.courier_handover",
      failureTransition: "exception.failed_delivery",
      escalationRule: { afterMinutes: 90, escalateToDepartment: "executive" },
      active: true,
    },
    {
      code: "wf_delivery_completed",
      name: "Stage 6A → 6B: Delivered COD to Finance Bank Reconciliation",
      triggerEvent: "logistics.delivered",
      conditions: {},
      responsibleDepartment: "finance",
      responsibleRole: "finance",
      requiredAction: "Verify courier COD remittance & match bank statement",
      slaMinutes: 1440,
      approvalRequired: true,
      successTransition: "finance.bank_reconciled",
      failureTransition: "exception.cod_mismatch",
      escalationRule: { afterMinutes: 2880, escalateToDepartment: "executive" },
      active: true,
    },
  ];

  return defs.map((d) => ({
    ...d,
    id: `wfd_${tenantId}_${d.code}`,
    tenantId,
    createdAtUtc: now,
  }));
}

export class OpsOperatingSystem {
  private definitionsByTenant = new Map<string, WorkflowDefinitionRecord[]>();
  private instancesByTenant = new Map<string, WorkflowInstanceRecord[]>();
  private tasksByTenant = new Map<string, OpsTaskRecord[]>();
  private handoversByTenant = new Map<string, OpsHandoverRecord[]>();
  private commentsByTenant = new Map<string, InternalCommentRecord[]>();
  private notificationsByTenant = new Map<string, OpsNotificationRecord[]>();
  private exceptionsByTenant = new Map<string, OpsExceptionRecord[]>();
  private outboxByTenant = new Map<string, EventOutboxRecord[]>();
  private consumptionsByKey = new Map<string, EventConsumptionRecord>();
  private forceFailNotificationOnce = false;
  private auditHook: ((entry: OpsAuditHook) => void) | null = null;

  setAuditHook(hook: (entry: OpsAuditHook) => void): void {
    this.auditHook = hook;
  }

  /** Used in automated tests to verify outbox retry & decoupled notification delivery. */
  setSimulateNotificationFailureOnce(fail: boolean): void {
    this.forceFailNotificationOnce = fail;
  }

  private emitAudit(entry: OpsAuditHook): void {
    this.auditHook?.(entry);
  }

  getWorkflowDefinitions(tenantId: string): WorkflowDefinitionRecord[] {
    let list = this.definitionsByTenant.get(tenantId);
    if (!list) {
      list = buildDefaultWorkflowDefinitions(tenantId);
      this.definitionsByTenant.set(tenantId, list);
    }
    return list;
  }

  upsertWorkflowDefinition(
    tenantId: string,
    input: Partial<WorkflowDefinitionRecord> & { code: string; name: string; triggerEvent: string }
  ): WorkflowDefinitionRecord {
    const list = this.getWorkflowDefinitions(tenantId);
    const existing = list.find((d) => d.code === input.code);
    if (existing) {
      Object.assign(existing, input);
      return existing;
    }
    const created: WorkflowDefinitionRecord = {
      id: `wfd_${crypto.randomUUID().slice(0, 8)}`,
      tenantId,
      code: input.code,
      name: input.name,
      triggerEvent: input.triggerEvent,
      conditions: input.conditions ?? {},
      responsibleDepartment: input.responsibleDepartment ?? "operations",
      responsibleRole: input.responsibleRole ?? "operations_inventory",
      requiredAction: input.requiredAction ?? input.name,
      slaMinutes: Math.max(5, Number(input.slaMinutes) || 120),
      approvalRequired: Boolean(input.approvalRequired),
      successTransition: input.successTransition ?? "completed",
      failureTransition: input.failureTransition ?? "exception.missed_sla",
      escalationRule: input.escalationRule ?? { afterMinutes: 180, escalateToDepartment: "executive" },
      active: input.active ?? true,
      createdAtUtc: new Date().toISOString(),
    };
    list.push(created);
    return created;
  }

  getWorkflowInstances(tenantId: string): WorkflowInstanceRecord[] {
    return this.instancesByTenant.get(tenantId) ?? [];
  }

  // ---- TaskService ----
  listTasks(tenantId: string, filters?: { departmentId?: string; assignedUserId?: string; status?: TaskStatus }): OpsTaskRecord[] {
    const list = this.tasksByTenant.get(tenantId) ?? [];
    return list.filter((t) => {
      if (filters?.departmentId && t.departmentId !== filters.departmentId) return false;
      if (filters?.assignedUserId && t.assignedUserId !== filters.assignedUserId) return false;
      if (filters?.status && t.status !== filters.status) return false;
      return true;
    });
  }

  createTask(input: {
    tenantId: string;
    workflowInstanceId?: string | null;
    correlationId?: string;
    title: string;
    description?: string;
    departmentId: string;
    assignedRole: string;
    assignedUserId?: string | null;
    createdById: string;
    createdByName: string;
    createdByRole?: string;
    entityType?: string;
    entityId?: string;
    priority?: TaskPriority;
    dependsOnTaskId?: string | null;
    approvalRequired?: boolean;
    slaMinutes?: number;
  }): OpsTaskRecord {
    const now = new Date().toISOString();
    const task: OpsTaskRecord = {
      id: `tsk_${crypto.randomUUID().slice(0, 8)}`,
      tenantId: input.tenantId,
      workflowInstanceId: input.workflowInstanceId ?? null,
      correlationId: input.correlationId ?? `corr_${crypto.randomUUID().slice(0, 8)}`,
      title: input.title,
      description: input.description ?? "",
      departmentId: input.departmentId,
      assignedRole: input.assignedRole,
      assignedUserId: input.assignedUserId ?? null,
      createdById: input.createdById,
      createdByName: input.createdByName,
      entityType: input.entityType ?? "general",
      entityId: input.entityId ?? "",
      priority: input.priority ?? "normal",
      status: input.dependsOnTaskId ? "blocked" : "todo",
      dependsOnTaskId: input.dependsOnTaskId ?? null,
      approvalRequired: Boolean(input.approvalRequired),
      deadlineAtUtc: addMinutesIso(input.slaMinutes ?? 120),
      completedAtUtc: null,
      createdAtUtc: now,
      updatedAtUtc: now,
    };
    const list = this.tasksByTenant.get(input.tenantId) ?? [];
    list.unshift(task);
    this.tasksByTenant.set(input.tenantId, list);
    this.emitAudit({
      tenantId: input.tenantId,
      actorId: input.createdById,
      actorName: input.createdByName,
      actorRole: input.createdByRole ?? input.assignedRole,
      action: "task.created",
      targetType: "system",
      targetId: task.id,
      targetLabel: task.title,
      reason: `Assigned to ${task.departmentId}`,
      metadata: { correlationId: task.correlationId, dependsOnTaskId: task.dependsOnTaskId },
    });
    return task;
  }

  updateTaskStatus(input: {
    tenantId: string;
    taskId: string;
    status: TaskStatus;
    actorId: string;
    actorName: string;
    actorRole: string;
    assignedUserId?: string | null;
  }): { ok: true; task: OpsTaskRecord } | { ok: false; code: 404 | 409; message: string } {
    const list = this.tasksByTenant.get(input.tenantId) ?? [];
    const task = list.find((t) => t.id === input.taskId);
    if (!task) return { ok: false, code: 404, message: "Task not found." };

    if (input.status === "completed" && task.dependsOnTaskId) {
      const dep = list.find((t) => t.id === task.dependsOnTaskId);
      if (dep && dep.status !== "completed") {
        return {
          ok: false,
          code: 409,
          message: `Task is blocked until dependency "${dep.title}" is completed.`,
        };
      }
    }

    task.status = input.status;
    if (input.assignedUserId !== undefined) task.assignedUserId = input.assignedUserId;
    task.updatedAtUtc = new Date().toISOString();
    if (input.status === "completed") {
      task.completedAtUtc = task.updatedAtUtc;
      // Automatically unblock any dependent tasks
      for (const dependent of list) {
        if (dependent.dependsOnTaskId === task.id && dependent.status === "blocked") {
          dependent.status = "todo";
          dependent.updatedAtUtc = task.updatedAtUtc;
        }
      }
    }

    this.emitAudit({
      tenantId: input.tenantId,
      actorId: input.actorId,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: `task.${input.status}`,
      targetType: "system",
      targetId: task.id,
      targetLabel: task.title,
      reason: `Task transitioned to ${input.status}`,
      metadata: { correlationId: task.correlationId },
    });
    return { ok: true, task };
  }

  // ---- HandoverService ----
  listHandovers(tenantId: string): OpsHandoverRecord[] {
    return this.handoversByTenant.get(tenantId) ?? [];
  }

  createHandover(input: {
    tenantId: string;
    correlationId?: string;
    fromDepartment: string;
    fromUserId: string;
    fromUserName: string;
    fromUserRole: string;
    toDepartment: string;
    toRole: string;
    toUserId?: string | null;
    entityType: string;
    entityId: string;
    entityLabel: string;
    summary: string;
  }): OpsHandoverRecord {
    const now = new Date().toISOString();
    const handover: OpsHandoverRecord = {
      id: `hnd_${crypto.randomUUID().slice(0, 8)}`,
      tenantId: input.tenantId,
      correlationId: input.correlationId ?? `corr_${crypto.randomUUID().slice(0, 8)}`,
      fromDepartment: input.fromDepartment,
      fromUserId: input.fromUserId,
      fromUserName: input.fromUserName,
      toDepartment: input.toDepartment,
      toRole: input.toRole,
      toUserId: input.toUserId ?? null,
      entityType: input.entityType,
      entityId: input.entityId,
      entityLabel: input.entityLabel,
      summary: input.summary,
      status: "pending",
      rejectionReason: "",
      acceptedById: null,
      acceptedAtUtc: null,
      createdAtUtc: now,
      updatedAtUtc: now,
    };
    const list = this.handoversByTenant.get(input.tenantId) ?? [];
    list.unshift(handover);
    this.handoversByTenant.set(input.tenantId, list);

    this.createNotification({
      tenantId: input.tenantId,
      recipientDepartment: input.toDepartment,
      recipientRole: input.toRole,
      recipientUserId: input.toUserId ?? null,
      correlationId: handover.correlationId,
      title: `Handover from ${input.fromDepartment}: ${input.entityLabel}`,
      message: input.summary,
      entityType: input.entityType,
      entityId: input.entityId,
      severity: "info",
    });

    this.emitAudit({
      tenantId: input.tenantId,
      actorId: input.fromUserId,
      actorName: input.fromUserName,
      actorRole: input.fromUserRole,
      action: "handover.created",
      targetType: "system",
      targetId: handover.id,
      targetLabel: handover.entityLabel,
      reason: `Handover ${handover.fromDepartment} -> ${handover.toDepartment}`,
      metadata: { correlationId: handover.correlationId },
    });
    return handover;
  }

  decideHandover(input: {
    tenantId: string;
    handoverId: string;
    decision: "accepted" | "rejected" | "escalated" | "resolved";
    reason?: string;
    actorId: string;
    actorName: string;
    actorRole: string;
  }): { ok: true; handover: OpsHandoverRecord } | { ok: false; code: 400 | 404; message: string } {
    const list = this.handoversByTenant.get(input.tenantId) ?? [];
    const handover = list.find((h) => h.id === input.handoverId);
    if (!handover) return { ok: false, code: 404, message: "Handover not found." };
    if (input.decision === "rejected" && (!input.reason || input.reason.trim().length < 3)) {
      return { ok: false, code: 400, message: "Rejection reason is required." };
    }
    handover.status = input.decision;
    handover.rejectionReason = input.decision === "rejected" ? (input.reason ?? "").trim() : handover.rejectionReason;
    handover.updatedAtUtc = new Date().toISOString();
    if (input.decision === "accepted") {
      handover.acceptedById = input.actorId;
      handover.acceptedAtUtc = handover.updatedAtUtc;
    }

    this.createNotification({
      tenantId: input.tenantId,
      recipientUserId: handover.fromUserId,
      recipientDepartment: handover.fromDepartment,
      correlationId: handover.correlationId,
      title: `Handover ${input.decision}: ${handover.entityLabel}`,
      message: input.reason?.trim() || `${input.actorName} marked handover ${input.decision}.`,
      entityType: handover.entityType,
      entityId: handover.entityId,
      severity: input.decision === "rejected" || input.decision === "escalated" ? "warning" : "info",
    });

    this.emitAudit({
      tenantId: input.tenantId,
      actorId: input.actorId,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: `handover.${input.decision}`,
      targetType: "system",
      targetId: handover.id,
      targetLabel: handover.entityLabel,
      reason: input.reason?.trim() || `Handover ${input.decision}`,
      metadata: { correlationId: handover.correlationId },
    });
    return { ok: true, handover };
  }

  // ---- CommentService ----
  listComments(tenantId: string, filters?: { entityType?: string; entityId?: string }): InternalCommentRecord[] {
    const list = this.commentsByTenant.get(tenantId) ?? [];
    return list.filter((c) => {
      if (filters?.entityType && c.entityType !== filters.entityType) return false;
      if (filters?.entityId && c.entityId !== filters.entityId) return false;
      return true;
    });
  }

  addComment(input: {
    tenantId: string;
    entityType: string;
    entityId: string;
    authorId: string;
    authorName: string;
    authorRole: string;
    body: string;
    commentType?: CommentType;
    mentions?: string[];
    attachments?: Array<{ name: string; url: string }>;
    taskId?: string | null;
  }): InternalCommentRecord {
    const record: InternalCommentRecord = {
      id: `cmt_${crypto.randomUUID().slice(0, 8)}`,
      tenantId: input.tenantId,
      entityType: input.entityType,
      entityId: input.entityId,
      authorId: input.authorId,
      authorName: input.authorName,
      authorRole: input.authorRole,
      authorDepartment: getDepartmentForRole(input.authorRole),
      body: input.body,
      commentType: input.commentType ?? "comment",
      mentions: input.mentions ?? [],
      attachments: input.attachments ?? [],
      taskId: input.taskId ?? null,
      createdAtUtc: new Date().toISOString(),
    };
    const list = this.commentsByTenant.get(input.tenantId) ?? [];
    list.unshift(record);
    this.commentsByTenant.set(input.tenantId, list);

    for (const mention of record.mentions) {
      this.createNotification({
        tenantId: input.tenantId,
        recipientDepartment: mention.startsWith("@") ? mention.slice(1) : mention,
        correlationId: `cmt_${record.id}`,
        title: `${input.authorName} mentioned ${mention}`,
        message: input.body.slice(0, 140),
        entityType: input.entityType,
        entityId: input.entityId,
        severity: input.commentType === "escalation" ? "urgent" : "info",
      });
    }
    return record;
  }

  // ---- NotificationService ----
  listNotifications(
    tenantId: string,
    user: { userId: string; role: string }
  ): OpsNotificationRecord[] {
    const dept = getDepartmentForRole(user.role);
    const list = this.notificationsByTenant.get(tenantId) ?? [];
    if (user.role === "owner") return list;
    return list.filter(
      (n) =>
        n.recipientUserId === user.userId ||
        n.recipientRole === user.role ||
        n.recipientDepartment === dept ||
        (!n.recipientUserId && !n.recipientRole && !n.recipientDepartment)
    );
  }

  createNotification(input: {
    tenantId: string;
    recipientUserId?: string | null;
    recipientRole?: string | null;
    recipientDepartment?: string | null;
    correlationId: string;
    title: string;
    message: string;
    entityType?: string;
    entityId?: string;
    severity?: "info" | "warning" | "urgent";
  }): OpsNotificationRecord {
    const notif: OpsNotificationRecord = {
      id: `ntf_${crypto.randomUUID().slice(0, 8)}`,
      tenantId: input.tenantId,
      recipientUserId: input.recipientUserId ?? null,
      recipientRole: input.recipientRole ?? null,
      recipientDepartment: input.recipientDepartment ?? null,
      correlationId: input.correlationId,
      title: input.title,
      message: input.message,
      entityType: input.entityType ?? "system",
      entityId: input.entityId ?? "",
      severity: input.severity ?? "info",
      readAtUtc: null,
      createdAtUtc: new Date().toISOString(),
    };
    const list = this.notificationsByTenant.get(input.tenantId) ?? [];
    list.unshift(notif);
    this.notificationsByTenant.set(input.tenantId, list);
    return notif;
  }

  markNotificationRead(tenantId: string, notificationId: string): OpsNotificationRecord | null {
    const list = this.notificationsByTenant.get(tenantId) ?? [];
    const found = list.find((n) => n.id === notificationId) ?? null;
    if (found && !found.readAtUtc) {
      found.readAtUtc = new Date().toISOString();
    }
    return found;
  }

  // ---- ExceptionService ----
  listExceptions(tenantId: string, status?: ExceptionStatus): OpsExceptionRecord[] {
    const list = this.exceptionsByTenant.get(tenantId) ?? [];
    return status ? list.filter((e) => e.status === status) : list;
  }

  createException(input: {
    tenantId: string;
    correlationId?: string;
    exceptionType: ExceptionType;
    ownerDepartment: string;
    ownerUserId?: string | null;
    priority?: ExceptionPriority;
    reason: string;
    entityType?: string;
    entityId?: string;
    slaMinutes?: number;
    actorId: string;
    actorName: string;
    actorRole: string;
  }): OpsExceptionRecord {
    const now = new Date().toISOString();
    const exc: OpsExceptionRecord = {
      id: `exc_${crypto.randomUUID().slice(0, 8)}`,
      tenantId: input.tenantId,
      correlationId: input.correlationId ?? `corr_${crypto.randomUUID().slice(0, 8)}`,
      exceptionType: input.exceptionType,
      ownerDepartment: input.ownerDepartment,
      ownerUserId: input.ownerUserId ?? null,
      priority: input.priority ?? "high",
      status: "open",
      reason: input.reason,
      resolutionNote: "",
      entityType: input.entityType ?? "order",
      entityId: input.entityId ?? "",
      deadlineAtUtc: addMinutesIso(input.slaMinutes ?? 120),
      resolvedAtUtc: null,
      createdAtUtc: now,
      updatedAtUtc: now,
    };
    const list = this.exceptionsByTenant.get(input.tenantId) ?? [];
    list.unshift(exc);
    this.exceptionsByTenant.set(input.tenantId, list);

    this.createNotification({
      tenantId: input.tenantId,
      recipientDepartment: input.ownerDepartment,
      recipientUserId: input.ownerUserId ?? null,
      correlationId: exc.correlationId,
      title: `Exception [${exc.exceptionType.replace(/_/g, " ")}]`,
      message: exc.reason,
      entityType: exc.entityType,
      entityId: exc.entityId,
      severity: exc.priority === "critical" || exc.priority === "high" ? "urgent" : "warning",
    });

    this.emitAudit({
      tenantId: input.tenantId,
      actorId: input.actorId,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: "exception.opened",
      targetType: "system",
      targetId: exc.id,
      targetLabel: exc.exceptionType,
      reason: exc.reason,
      metadata: { correlationId: exc.correlationId, priority: exc.priority },
    });
    return exc;
  }

  updateException(input: {
    tenantId: string;
    exceptionId: string;
    status: ExceptionStatus;
    resolutionNote?: string;
    actorId: string;
    actorName: string;
    actorRole: string;
  }): OpsExceptionRecord | null {
    const list = this.exceptionsByTenant.get(input.tenantId) ?? [];
    const exc = list.find((e) => e.id === input.exceptionId) ?? null;
    if (!exc) return null;
    exc.status = input.status;
    if (input.resolutionNote !== undefined) exc.resolutionNote = input.resolutionNote;
    exc.updatedAtUtc = new Date().toISOString();
    if (input.status === "resolved" || input.status === "closed") {
      exc.resolvedAtUtc = exc.updatedAtUtc;
    }
    if (input.status === "escalated") {
      this.createNotification({
        tenantId: input.tenantId,
        recipientDepartment: "executive",
        recipientRole: "owner",
        correlationId: exc.correlationId,
        title: `Escalated Exception: ${exc.exceptionType}`,
        message: exc.reason,
        entityType: exc.entityType,
        entityId: exc.entityId,
        severity: "urgent",
      });
    }
    this.emitAudit({
      tenantId: input.tenantId,
      actorId: input.actorId,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: `exception.${input.status}`,
      targetType: "system",
      targetId: exc.id,
      targetLabel: exc.exceptionType,
      reason: exc.resolutionNote || exc.reason,
      metadata: { correlationId: exc.correlationId },
    });
    return exc;
  }

  // ---- EventService, EventOutbox & EventConsumer ----
  listOutbox(tenantId: string): EventOutboxRecord[] {
    return this.outboxByTenant.get(tenantId) ?? [];
  }

  emitEvent(input: {
    tenantId: string;
    eventType: string;
    correlationId: string;
    idempotencyKey: string;
    payload: Record<string, unknown>;
  }): { event: EventOutboxRecord; deduplicated: boolean } {
    const list = this.outboxByTenant.get(input.tenantId) ?? [];
    const existing = list.find((e) => e.idempotencyKey === input.idempotencyKey);
    if (existing) {
      return { event: existing, deduplicated: true };
    }
    const event: EventOutboxRecord = {
      id: `evt_${crypto.randomUUID().slice(0, 8)}`,
      tenantId: input.tenantId,
      eventType: input.eventType,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      payload: input.payload,
      status: "pending",
      attempts: 0,
      maxAttempts: 3,
      lastError: "",
      nextRetryAtUtc: null,
      processedAtUtc: null,
      createdAtUtc: new Date().toISOString(),
    };
    list.unshift(event);
    this.outboxByTenant.set(input.tenantId, list);
    this.processOutboxEvent(event);
    return { event, deduplicated: false };
  }

  retryOutbox(tenantId: string): number {
    const list = this.outboxByTenant.get(tenantId) ?? [];
    let retried = 0;
    for (const evt of list) {
      if (evt.status === "failed" || evt.status === "pending") {
        this.processOutboxEvent(evt);
        retried += 1;
      }
    }
    return retried;
  }

  private processOutboxEvent(event: EventOutboxRecord): void {
    event.status = "processing";
    event.attempts += 1;
    try {
      if (this.forceFailNotificationOnce) {
        this.forceFailNotificationOnce = false;
        throw new Error("Simulated transient notification delivery error");
      }

      const consumerName = "workflow_engine_v1";
      const dedupeKey = `${event.id}:${consumerName}`;
      if (!this.consumptionsByKey.has(dedupeKey)) {
        this.runWorkflowConsumer(event);
        this.consumptionsByKey.set(dedupeKey, {
          id: `cns_${crypto.randomUUID().slice(0, 8)}`,
          tenantId: event.tenantId,
          eventId: event.id,
          consumerName,
          processedAtUtc: new Date().toISOString(),
        });
      }

      event.status = "processed";
      event.lastError = "";
      event.processedAtUtc = new Date().toISOString();
    } catch (err) {
      event.lastError = err instanceof Error ? err.message : "Outbox processing error";
      event.status = event.attempts >= event.maxAttempts ? "dead_letter" : "failed";
      event.nextRetryAtUtc = addMinutesIso(1);
    }
  }

  private runWorkflowConsumer(event: EventOutboxRecord): void {
    const defs = this.getWorkflowDefinitions(event.tenantId).filter(
      (d) => d.active && d.triggerEvent === event.eventType
    );
    const now = new Date().toISOString();
    const instances = this.instancesByTenant.get(event.tenantId) ?? [];

    for (const def of defs) {
      const entityType = String(event.payload.entityType ?? "order");
      const entityId = String(event.payload.entityId ?? event.correlationId);
      const instance: WorkflowInstanceRecord = {
        id: `wfi_${crypto.randomUUID().slice(0, 8)}`,
        tenantId: event.tenantId,
        definitionId: def.id,
        correlationId: event.correlationId,
        entityType,
        entityId,
        currentStage: def.code,
        status: def.approvalRequired ? "waiting_approval" : "running",
        assignedDepartment: def.responsibleDepartment,
        assignedUserId: null,
        deadlineAtUtc: addMinutesIso(def.slaMinutes),
        createdAtUtc: now,
        updatedAtUtc: now,
      };
      instances.unshift(instance);
      this.instancesByTenant.set(event.tenantId, instances);

      this.createTask({
        tenantId: event.tenantId,
        workflowInstanceId: instance.id,
        correlationId: event.correlationId,
        title: `${def.name} (${entityId})`,
        description: def.requiredAction,
        departmentId: def.responsibleDepartment,
        assignedRole: def.responsibleRole,
        createdById: "system_workflow",
        createdByName: "Workflow Engine",
        createdByRole: "owner",
        entityType,
        entityId,
        priority: "high",
        approvalRequired: def.approvalRequired,
        slaMinutes: def.slaMinutes,
      });

      this.createNotification({
        tenantId: event.tenantId,
        recipientDepartment: def.responsibleDepartment,
        recipientRole: def.responsibleRole,
        correlationId: event.correlationId,
        title: def.name,
        message: `${def.requiredAction} (${entityId})`,
        entityType,
        entityId,
        severity: "info",
      });
    }
  }
}

export const opsEngine = new OpsOperatingSystem();
