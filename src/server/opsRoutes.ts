import type { Express, Request, Response } from "express";
import {
  EXCEPTION_TYPES,
  getDepartmentForRole,
  opsEngine,
  type CommentType,
  type ExceptionPriority,
  type ExceptionStatus,
  type ExceptionType,
  type TaskPriority,
  type TaskStatus,
} from "./opsEngine.ts";

export interface OpsRouteUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
}

export interface OpsTenantRequest extends Request {
  tenantId?: string;
}

export interface OpsRouteDeps {
  authLimiter: (req: Request, res: Response, next: () => void) => void;
  requireBearerUser: (req: OpsTenantRequest, res: Response) => OpsRouteUser | null;
  requirePermission: (perm: string, req: OpsTenantRequest, res: Response) => OpsRouteUser | null;
  userHasPermission: (user: OpsRouteUser, perm: string) => boolean;
  sendProblem: (res: Response, status: number, title: string, detail: string) => void;
  sendValidationProblem: (res: Response, errors: Record<string, string[]>) => void;
  stripControlChars: (val: string) => string;
  getIntelligenceSnapshot: (tenantId: string) => {
    totalOrders: number;
    confirmedOrders: number;
    dispatchedOrders: number;
    deliveredOrders: number;
    draftOrders: number;
    totalRevenue: number;
    cogs: number;
    grossProfit: number;
    operatingExpenses: number;
    netProfit: number;
    codOutstanding: number;
    codReconciled: number;
    reconciliationVariance: number;
    lowStockCount: number;
    outOfStockCount: number;
    totalProducts: number;
    supplierCount: number;
    avgSupplierRating: number;
    pendingApprovals: number;
  };
  getAuditLogs: (tenantId: string) => unknown[];
}

export function registerOpsRoutes(app: Express, deps: OpsRouteDeps): void {
  const requireOpsStaff = (req: OpsTenantRequest, res: Response): OpsRouteUser | null => {
    const user = deps.requireBearerUser(req, res);
    if (!user) return null;
    if (user.role === "customer") {
      deps.sendProblem(res, 403, "Forbidden", "Operational staff access is required for Work Centre.");
      return null;
    }
    return user;
  };

  // 1. Work Centre Overview (My Dashboard)
  app.get("/api/v1/admin/work-centre/summary", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const tenantId = req.tenantId!;
    const dept = getDepartmentForRole(user.role);
    const allTasks = opsEngine.listTasks(tenantId);
    const myTasks = allTasks.filter((t) => t.assignedUserId === user.id || (t.assignedRole === user.role && !t.assignedUserId));
    const deptTasks = user.role === "owner" ? allTasks : allTasks.filter((t) => t.departmentId === dept);
    const handovers = opsEngine.listHandovers(tenantId);
    const incomingHandovers =
      user.role === "owner"
        ? handovers.filter((h) => h.status === "pending")
        : handovers.filter((h) => h.toDepartment === dept && h.status === "pending");
    const notifications = opsEngine.listNotifications(tenantId, { userId: user.id, role: user.role });
    const unreadNotifications = notifications.filter((n) => !n.readAtUtc).length;
    const exceptions = opsEngine.listExceptions(tenantId);
    const openExceptions = exceptions.filter((e) => e.status !== "resolved" && e.status !== "closed");

    res.json({
      department: dept,
      myTaskCount: myTasks.filter((t) => t.status !== "completed" && t.status !== "cancelled").length,
      deptTaskCount: deptTasks.filter((t) => t.status !== "completed" && t.status !== "cancelled").length,
      pendingHandoversCount: incomingHandovers.length,
      unreadNotificationsCount: unreadNotifications,
      openExceptionsCount: openExceptions.length,
      escalatedCount: openExceptions.filter((e) => e.status === "escalated").length,
    });
  });

  // 2. Tasks & Task Dependencies
  app.get("/api/v1/admin/work-centre/tasks", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const tenantId = req.tenantId!;
    const scope = typeof req.query.scope === "string" ? req.query.scope : "department";
    const dept = getDepartmentForRole(user.role);
    const all = opsEngine.listTasks(tenantId);
    const tasks =
      user.role === "owner" || scope === "all"
        ? all
        : scope === "mine"
          ? all.filter((t) => t.assignedUserId === user.id || (t.assignedRole === user.role && !t.assignedUserId))
          : all.filter((t) => t.departmentId === dept || t.createdById === user.id);
    res.json({ tasks });
  });

  app.post("/api/v1/admin/work-centre/tasks", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = typeof body.title === "string" ? deps.stripControlChars(body.title) : "";
    if (title.length < 3) {
      deps.sendValidationProblem(res, { Title: ["Task title must be at least 3 characters."] });
      return;
    }
    const departmentId =
      typeof body.departmentId === "string" && body.departmentId.trim()
        ? deps.stripControlChars(body.departmentId)
        : getDepartmentForRole(user.role);
    const assignedRole =
      typeof body.assignedRole === "string" && body.assignedRole.trim()
        ? deps.stripControlChars(body.assignedRole)
        : user.role;
    const priority = (["low", "normal", "high", "urgent"].includes(String(body.priority))
      ? String(body.priority)
      : "normal") as TaskPriority;

    const task = opsEngine.createTask({
      tenantId: req.tenantId!,
      title,
      description: typeof body.description === "string" ? deps.stripControlChars(body.description) : "",
      departmentId,
      assignedRole,
      assignedUserId: typeof body.assignedUserId === "string" ? body.assignedUserId : null,
      createdById: user.id,
      createdByName: user.fullName,
      createdByRole: user.role,
      entityType: typeof body.entityType === "string" ? deps.stripControlChars(body.entityType) : "general",
      entityId: typeof body.entityId === "string" ? deps.stripControlChars(body.entityId) : "",
      priority,
      dependsOnTaskId: typeof body.dependsOnTaskId === "string" && body.dependsOnTaskId ? body.dependsOnTaskId : null,
      approvalRequired: Boolean(body.approvalRequired),
      slaMinutes: Number(body.slaMinutes) || 120,
    });
    res.status(201).json(task);
  });

  app.patch("/api/v1/admin/work-centre/tasks/:taskId", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const status = String(body.status ?? "in_progress") as TaskStatus;
    if (!["todo", "in_progress", "blocked", "in_review", "completed", "cancelled"].includes(status)) {
      deps.sendValidationProblem(res, { Status: ["Invalid task status."] });
      return;
    }
    const result = opsEngine.updateTaskStatus({
      tenantId: req.tenantId!,
      taskId: String(req.params.taskId ?? ""),
      status,
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      assignedUserId: typeof body.assignedUserId === "string" ? body.assignedUserId : undefined,
    });
    if (!result.ok) {
      deps.sendProblem(res, result.code, result.code === 409 ? "Task dependency blocked" : "Not found", result.message);
      return;
    }
    res.json(result.task);
  });

  // 3. Inter-Department Handovers & Cross-Department Requests
  app.get("/api/v1/admin/work-centre/handovers", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const dept = getDepartmentForRole(user.role);
    const all = opsEngine.listHandovers(req.tenantId!);
    const handovers =
      user.role === "owner"
        ? all
        : all.filter((h) => h.toDepartment === dept || h.fromDepartment === dept || h.fromUserId === user.id);
    res.json({ handovers });
  });

  app.post("/api/v1/admin/work-centre/handovers", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const toDepartment = typeof body.toDepartment === "string" ? deps.stripControlChars(body.toDepartment) : "";
    const entityLabel = typeof body.entityLabel === "string" ? deps.stripControlChars(body.entityLabel) : "";
    if (!toDepartment || entityLabel.length < 2) {
      deps.sendValidationProblem(res, { Handover: ["Target department and subject label are required."] });
      return;
    }
    const handover = opsEngine.createHandover({
      tenantId: req.tenantId!,
      fromDepartment: getDepartmentForRole(user.role),
      fromUserId: user.id,
      fromUserName: user.fullName,
      fromUserRole: user.role,
      toDepartment,
      toRole: typeof body.toRole === "string" ? deps.stripControlChars(body.toRole) : toDepartment,
      toUserId: typeof body.toUserId === "string" ? body.toUserId : null,
      entityType: typeof body.entityType === "string" ? deps.stripControlChars(body.entityType) : "request",
      entityId: typeof body.entityId === "string" ? deps.stripControlChars(body.entityId) : `REQ-${Date.now()}`,
      entityLabel,
      summary: typeof body.summary === "string" ? deps.stripControlChars(body.summary) : "",
    });
    res.status(201).json(handover);
  });

  app.post("/api/v1/admin/work-centre/handovers/:handoverId/decide", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const decision = String(body.decision ?? "accepted") as "accepted" | "rejected" | "escalated" | "resolved";
    if (!["accepted", "rejected", "escalated", "resolved"].includes(decision)) {
      deps.sendValidationProblem(res, { Decision: ["Invalid handover decision."] });
      return;
    }
    const result = opsEngine.decideHandover({
      tenantId: req.tenantId!,
      handoverId: String(req.params.handoverId ?? ""),
      decision,
      reason: typeof body.reason === "string" ? deps.stripControlChars(body.reason) : "",
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
    });
    if (!result.ok) {
      deps.sendProblem(res, result.code, result.code === 400 ? "Validation Error" : "Not found", result.message);
      return;
    }
    res.json(result.handover);
  });

  // 4. Internal Discussions & Entity Comments (@mentions, clarifications, attachments)
  app.get("/api/v1/admin/work-centre/comments", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const entityType = typeof req.query.entityType === "string" ? req.query.entityType : undefined;
    const entityId = typeof req.query.entityId === "string" ? req.query.entityId : undefined;
    res.json({ comments: opsEngine.listComments(req.tenantId!, { entityType, entityId }) });
  });

  app.post("/api/v1/admin/work-centre/comments", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const text = typeof body.body === "string" ? deps.stripControlChars(body.body) : "";
    if (text.length < 2) {
      deps.sendValidationProblem(res, { Body: ["Comment text is required."] });
      return;
    }
    const commentType = (["comment", "clarification", "cross_dept_request", "handover_note", "escalation", "resolution"].includes(
      String(body.commentType)
    )
      ? String(body.commentType)
      : "comment") as CommentType;
    const mentions = Array.isArray(body.mentions)
      ? body.mentions.filter((m): m is string => typeof m === "string").map((m) => deps.stripControlChars(m))
      : [];
    const record = opsEngine.addComment({
      tenantId: req.tenantId!,
      entityType: typeof body.entityType === "string" ? deps.stripControlChars(body.entityType) : "general",
      entityId: typeof body.entityId === "string" ? deps.stripControlChars(body.entityId) : "HQ",
      authorId: user.id,
      authorName: user.fullName,
      authorRole: user.role,
      body: text,
      commentType,
      mentions,
      taskId: typeof body.taskId === "string" ? body.taskId : null,
    });
    res.status(201).json(record);
  });

  // 5. Notifications (Role & User targeted, read/unread)
  app.get("/api/v1/admin/work-centre/notifications", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const notifications = opsEngine.listNotifications(req.tenantId!, { userId: user.id, role: user.role });
    res.json({ notifications, unreadCount: notifications.filter((n) => !n.readAtUtc).length });
  });

  app.post("/api/v1/admin/work-centre/notifications/:notificationId/read", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const updated = opsEngine.markNotificationRead(req.tenantId!, String(req.params.notificationId ?? ""));
    if (!updated) {
      deps.sendProblem(res, 404, "Not found", "Notification not found.");
      return;
    }
    res.json(updated);
  });

  // 6. Exceptions & Escalations (All 18 exception types)
  app.get("/api/v1/admin/work-centre/exceptions", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const status = typeof req.query.status === "string" ? (req.query.status as ExceptionStatus) : undefined;
    res.json({
      exceptions: opsEngine.listExceptions(req.tenantId!, status),
      exceptionTypes: EXCEPTION_TYPES,
    });
  });

  app.post("/api/v1/admin/work-centre/exceptions", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const exceptionType = String(body.exceptionType ?? "") as ExceptionType;
    if (!EXCEPTION_TYPES.includes(exceptionType)) {
      deps.sendValidationProblem(res, { ExceptionType: ["Choose one of the 18 standard e-commerce exception types."] });
      return;
    }
    const reason = typeof body.reason === "string" ? deps.stripControlChars(body.reason) : "";
    if (reason.length < 4) {
      deps.sendValidationProblem(res, { Reason: ["Exception reason is required."] });
      return;
    }
    const exc = opsEngine.createException({
      tenantId: req.tenantId!,
      exceptionType,
      ownerDepartment:
        typeof body.ownerDepartment === "string" && body.ownerDepartment.trim()
          ? deps.stripControlChars(body.ownerDepartment)
          : getDepartmentForRole(user.role),
      ownerUserId: typeof body.ownerUserId === "string" ? body.ownerUserId : null,
      priority: (["low", "medium", "high", "critical"].includes(String(body.priority))
        ? String(body.priority)
        : "high") as ExceptionPriority,
      reason,
      entityType: typeof body.entityType === "string" ? deps.stripControlChars(body.entityType) : "order",
      entityId: typeof body.entityId === "string" ? deps.stripControlChars(body.entityId) : "",
      slaMinutes: Number(body.slaMinutes) || 120,
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
    });
    res.status(201).json(exc);
  });

  app.patch("/api/v1/admin/work-centre/exceptions/:exceptionId", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const status = String(body.status ?? "investigating") as ExceptionStatus;
    if (!["open", "investigating", "escalated", "resolved", "closed"].includes(status)) {
      deps.sendValidationProblem(res, { Status: ["Invalid exception status."] });
      return;
    }
    const updated = opsEngine.updateException({
      tenantId: req.tenantId!,
      exceptionId: String(req.params.exceptionId ?? ""),
      status,
      resolutionNote: typeof body.resolutionNote === "string" ? deps.stripControlChars(body.resolutionNote) : undefined,
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
    });
    if (!updated) {
      deps.sendProblem(res, 404, "Not found", "Exception not found.");
      return;
    }
    res.json(updated);
  });

  // 7. Workflow Definitions, Instances & Transactional Event Outbox
  app.get("/api/v1/admin/work-centre/workflows", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const tenantId = req.tenantId!;
    res.json({
      definitions: opsEngine.getWorkflowDefinitions(tenantId),
      instances: opsEngine.getWorkflowInstances(tenantId),
      outbox: opsEngine.listOutbox(tenantId),
    });
  });

  app.post("/api/v1/admin/work-centre/outbox/retry", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const retried = opsEngine.retryOutbox(req.tenantId!);
    res.json({ retried, outbox: opsEngine.listOutbox(req.tenantId!) });
  });

  // 8. Operational Intelligence (Authoritative KPI Formulas)
  app.get("/api/v1/admin/work-centre/intelligence", deps.authLimiter, (req: OpsTenantRequest, res: Response) => {
    const user = requireOpsStaff(req, res);
    if (!user) return;
    const tenantId = req.tenantId!;
    const snap = deps.getIntelligenceSnapshot(tenantId);
    const tasks = opsEngine.listTasks(tenantId);
    const handovers = opsEngine.listHandovers(tenantId);
    const exceptions = opsEngine.listExceptions(tenantId);

    const departments = [
      "commercial",
      "marketing",
      "customer_service",
      "order_management",
      "operations",
      "logistics",
      "finance",
      "executive",
    ];

    const departmentScorecards = departments.map((dept) => {
      const deptTasks = tasks.filter((t) => t.departmentId === dept);
      const completed = deptTasks.filter((t) => t.status === "completed").length;
      const openExc = exceptions.filter((e) => e.ownerDepartment === dept && e.status !== "resolved" && e.status !== "closed").length;
      const pendingHnd = handovers.filter((h) => h.toDepartment === dept && h.status === "pending").length;
      return {
        department: dept,
        totalTasks: deptTasks.length,
        completedTasks: completed,
        slaAdherencePct: deptTasks.length > 0 ? Math.round((completed / deptTasks.length) * 100) : 100,
        openExceptions: openExc,
        pendingHandovers: pendingHnd,
      };
    });

    const grossMarginPct = snap.totalRevenue > 0 ? Math.round((snap.grossProfit / snap.totalRevenue) * 100) : 0;
    const deliverySuccessPct =
      snap.dispatchedOrders > 0 ? Math.round((snap.deliveredOrders / snap.dispatchedOrders) * 100) : 100;

    res.json({
      departmentScorecards,
      conversionFunnel: {
        draftOrders: snap.draftOrders,
        totalOrders: snap.totalOrders,
        confirmedOrders: snap.confirmedOrders,
        dispatchedOrders: snap.dispatchedOrders,
        deliveredOrders: snap.deliveredOrders,
      },
      kpis: {
        grossMarginPct,
        grossProfit: snap.grossProfit,
        netProfit: snap.netProfit,
        codOutstanding: snap.codOutstanding,
        codReconciled: snap.codReconciled,
        reconciliationVariance: snap.reconciliationVariance,
        deliverySuccessPct,
        lowStockCount: snap.lowStockCount,
        outOfStockCount: snap.outOfStockCount,
        supplierCount: snap.supplierCount,
        avgSupplierRating: snap.avgSupplierRating,
        pendingApprovals: snap.pendingApprovals,
      },
      activityHistory: deps.getAuditLogs(tenantId).slice(0, 40),
    });
  });
}
