const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, "") ?? "";

function authHeaders(tenantId: string, accessToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    "X-Tenant-Id": tenantId,
  };
}

async function parseError(res: Response, fallback: string): Promise<Error> {
  try {
    const data = (await res.json()) as { detail?: string; title?: string };
    return new Error(data.detail || data.title || fallback);
  } catch {
    return new Error(fallback);
  }
}

export interface WorkCentreSummaryDto {
  department: string;
  myTaskCount: number;
  deptTaskCount: number;
  pendingHandoversCount: number;
  unreadNotificationsCount: number;
  openExceptionsCount: number;
  escalatedCount: number;
}

export interface OpsTaskDto {
  id: string;
  correlationId: string;
  title: string;
  description: string;
  departmentId: string;
  assignedRole: string;
  assignedUserId: string | null;
  createdByName: string;
  entityType: string;
  entityId: string;
  priority: "low" | "normal" | "high" | "urgent";
  status: "todo" | "in_progress" | "blocked" | "in_review" | "completed" | "cancelled";
  dependsOnTaskId: string | null;
  approvalRequired: boolean;
  deadlineAtUtc: string;
  completedAtUtc: string | null;
  createdAtUtc: string;
}

export interface OpsHandoverDto {
  id: string;
  correlationId: string;
  fromDepartment: string;
  fromUserName: string;
  toDepartment: string;
  toRole: string;
  entityType: string;
  entityId: string;
  entityLabel: string;
  summary: string;
  status: "pending" | "accepted" | "rejected" | "escalated" | "resolved";
  rejectionReason: string;
  createdAtUtc: string;
}

export interface InternalCommentDto {
  id: string;
  entityType: string;
  entityId: string;
  authorName: string;
  authorRole: string;
  authorDepartment: string;
  body: string;
  commentType: string;
  mentions: string[];
  createdAtUtc: string;
}

export interface OpsNotificationDto {
  id: string;
  correlationId: string;
  title: string;
  message: string;
  entityType: string;
  entityId: string;
  severity: "info" | "warning" | "urgent";
  readAtUtc: string | null;
  createdAtUtc: string;
}

export interface OpsExceptionDto {
  id: string;
  correlationId: string;
  exceptionType: string;
  ownerDepartment: string;
  priority: "low" | "medium" | "high" | "critical";
  status: "open" | "investigating" | "escalated" | "resolved" | "closed";
  reason: string;
  resolutionNote: string;
  entityType: string;
  entityId: string;
  deadlineAtUtc: string;
  createdAtUtc: string;
}

export interface WorkCentreIntelligenceDto {
  departmentScorecards: Array<{
    department: string;
    totalTasks: number;
    completedTasks: number;
    slaAdherencePct: number;
    openExceptions: number;
    pendingHandovers: number;
  }>;
  conversionFunnel: {
    draftOrders: number;
    totalOrders: number;
    confirmedOrders: number;
    dispatchedOrders: number;
    deliveredOrders: number;
  };
  kpis: {
    grossMarginPct: number;
    grossProfit: number;
    netProfit: number;
    codOutstanding: number;
    codReconciled: number;
    reconciliationVariance: number;
    deliverySuccessPct: number;
    lowStockCount: number;
    outOfStockCount: number;
    supplierCount: number;
    avgSupplierRating: number;
    pendingApprovals: number;
  };
  activityHistory: Array<{
    id: string;
    actorName: string;
    actorRole: string;
    action: string;
    targetLabel: string;
    reason: string;
    createdAtUtc: string;
  }>;
}

export async function fetchWorkCentreSummary(tenantId: string, accessToken: string): Promise<WorkCentreSummaryDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/work-centre/summary`, {
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load Work Centre summary");
  return (await res.json()) as WorkCentreSummaryDto;
}

export async function fetchWorkCentreTasks(
  tenantId: string,
  accessToken: string,
  scope: "mine" | "department" | "all" = "department"
): Promise<{ tasks: OpsTaskDto[] }> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/work-centre/tasks?scope=${scope}`, {
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load tasks");
  return (await res.json()) as { tasks: OpsTaskDto[] };
}

export async function createWorkCentreTask(
  tenantId: string,
  accessToken: string,
  payload: { title: string; departmentId: string; assignedRole: string; priority: OpsTaskDto["priority"]; description?: string }
): Promise<OpsTaskDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/work-centre/tasks`, {
    method: "POST",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res, "Unable to create task");
  return (await res.json()) as OpsTaskDto;
}

export async function updateWorkCentreTaskStatus(
  tenantId: string,
  accessToken: string,
  taskId: string,
  status: OpsTaskDto["status"]
): Promise<OpsTaskDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/work-centre/tasks/${encodeURIComponent(taskId)}`, {
    method: "PATCH",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) throw await parseError(res, "Unable to update task");
  return (await res.json()) as OpsTaskDto;
}

export async function fetchWorkCentreHandovers(tenantId: string, accessToken: string): Promise<{ handovers: OpsHandoverDto[] }> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/work-centre/handovers`, {
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load handovers");
  return (await res.json()) as { handovers: OpsHandoverDto[] };
}

export async function createWorkCentreHandover(
  tenantId: string,
  accessToken: string,
  payload: { toDepartment: string; entityLabel: string; summary: string }
): Promise<OpsHandoverDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/work-centre/handovers`, {
    method: "POST",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res, "Unable to create handover");
  return (await res.json()) as OpsHandoverDto;
}

export async function decideWorkCentreHandover(
  tenantId: string,
  accessToken: string,
  handoverId: string,
  decision: "accepted" | "rejected" | "escalated" | "resolved",
  reason?: string
): Promise<OpsHandoverDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/work-centre/handovers/${encodeURIComponent(handoverId)}/decide`, {
    method: "POST",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify({ decision, reason }),
  });
  if (!res.ok) throw await parseError(res, "Unable to process handover");
  return (await res.json()) as OpsHandoverDto;
}

export async function fetchWorkCentreComments(tenantId: string, accessToken: string): Promise<{ comments: InternalCommentDto[] }> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/work-centre/comments`, {
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load discussions");
  return (await res.json()) as { comments: InternalCommentDto[] };
}

export async function postWorkCentreComment(
  tenantId: string,
  accessToken: string,
  payload: { entityType: string; entityId: string; body: string; commentType: string; mentions?: string[] }
): Promise<InternalCommentDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/work-centre/comments`, {
    method: "POST",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res, "Unable to post comment");
  return (await res.json()) as InternalCommentDto;
}

export async function fetchWorkCentreNotifications(
  tenantId: string,
  accessToken: string
): Promise<{ notifications: OpsNotificationDto[]; unreadCount: number }> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/work-centre/notifications`, {
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load notifications");
  return (await res.json()) as { notifications: OpsNotificationDto[]; unreadCount: number };
}

export async function markWorkCentreNotificationRead(
  tenantId: string,
  accessToken: string,
  notificationId: string
): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/work-centre/notifications/${encodeURIComponent(notificationId)}/read`, {
    method: "POST",
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to mark notification read");
}

export async function fetchWorkCentreExceptions(
  tenantId: string,
  accessToken: string
): Promise<{ exceptions: OpsExceptionDto[]; exceptionTypes: string[] }> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/work-centre/exceptions`, {
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load exceptions");
  return (await res.json()) as { exceptions: OpsExceptionDto[]; exceptionTypes: string[] };
}

export async function createWorkCentreException(
  tenantId: string,
  accessToken: string,
  payload: { exceptionType: string; ownerDepartment: string; priority: OpsExceptionDto["priority"]; reason: string; entityId?: string }
): Promise<OpsExceptionDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/work-centre/exceptions`, {
    method: "POST",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res, "Unable to log exception");
  return (await res.json()) as OpsExceptionDto;
}

export async function updateWorkCentreException(
  tenantId: string,
  accessToken: string,
  exceptionId: string,
  status: OpsExceptionDto["status"],
  resolutionNote?: string
): Promise<OpsExceptionDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/work-centre/exceptions/${encodeURIComponent(exceptionId)}`, {
    method: "PATCH",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify({ status, resolutionNote }),
  });
  if (!res.ok) throw await parseError(res, "Unable to update exception");
  return (await res.json()) as OpsExceptionDto;
}

export async function fetchWorkCentreIntelligence(
  tenantId: string,
  accessToken: string
): Promise<WorkCentreIntelligenceDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/work-centre/intelligence`, {
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load operational intelligence");
  return (await res.json()) as WorkCentreIntelligenceDto;
}
