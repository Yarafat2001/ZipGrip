import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  History,
  KeyRound,
  Pencil,
  Search,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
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
  createAdminUser,
  deleteAdminUser,
  fetchAdminAuditLogs,
  fetchAdminUsers,
  formatRoleLabel,
  updateAdminUser,
  updateAdminUserRole,
  type AdminUserDto,
  type CapabilityDefinitionDto,
  type Permission,
  type UserRole,
  type UserStatus,
} from "@/lib/api/admin";
import { ApiProblemError } from "@/lib/api/problemDetails";
import { cn } from "@/lib/utils";
import { useAuth } from "@/features/auth/AuthContext";
import { Can, usePermission } from "@/features/auth/Can";
import { useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "@/features/checkout/CartContext";

const STATUS_STYLES: Record<UserStatus, { label: string; dotClass: string; pillClass: string }> = {
  active: {
    label: "Active",
    dotClass: "bg-emerald-600 dark:bg-emerald-400",
    pillClass:
      "border-emerald-700/20 bg-emerald-50/85 text-emerald-900 dark:border-emerald-400/25 dark:bg-emerald-950/50 dark:text-emerald-200",
  },
  invited: {
    label: "Invited",
    dotClass: "bg-sky-600 dark:bg-sky-400",
    pillClass:
      "border-sky-700/20 bg-sky-50/85 text-sky-900 dark:border-sky-400/25 dark:bg-sky-950/50 dark:text-sky-200",
  },
  suspended: {
    label: "Suspended",
    dotClass: "bg-rose-600 dark:bg-rose-400",
    pillClass:
      "border-rose-700/25 bg-rose-50/90 text-rose-900 dark:border-rose-400/30 dark:bg-rose-950/50 dark:text-rose-200",
  },
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  "user.created": "Member added",
  "user.role_changed": "Role updated",
  "user.suspended": "Account suspended",
  "user.status_changed": "Status updated",
  "user.access_reset": "Access reset",
  "user.updated": "Profile updated",
  "user.deleted": "Account removed",
  "inventory.adjusted": "Stock adjusted",
};

function formatAuditTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function groupCapabilities(list: CapabilityDefinitionDto[]) {
  const groups = new Map<string, CapabilityDefinitionDto[]>();
  for (const cap of list) {
    const arr = groups.get(cap.group) ?? [];
    arr.push(cap);
    groups.set(cap.group, arr);
  }
  return [...groups.entries()];
}

export function TeamManagementPanel() {
  const { tenantId } = useTenant();
  const { user, getAccessToken } = useAuth();
  const { showToast } = useCart();
  const queryClient = useQueryClient();

  const canManageUsers = usePermission("users.manage");
  const canManageRoles = usePermission("roles.manage");
  const canReadAudit = usePermission("audit.read");

  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | UserRole>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | UserStatus>("all");

  // Invite modal state
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<UserRole>("customer_service");
  const [inviteStatus, setInviteStatus] = useState<"active" | "invited">("invited");
  const [invitePassword, setInvitePassword] = useState("");
  const [inviteOverrides, setInviteOverrides] = useState<Permission[]>([]);
  const [inviteFieldErrors, setInviteFieldErrors] = useState<Record<string, string>>({});
  const [inviteGeneralError, setInviteGeneralError] = useState("");

  // Edit drawer state
  const [editingUser, setEditingUser] = useState<AdminUserDto | null>(null);
  const [editName, setEditName] = useState("");
  const [editRole, setEditRole] = useState<UserRole>("customer");
  const [editStatus, setEditStatus] = useState<UserStatus>("active");
  const [editOverrides, setEditOverrides] = useState<Permission[]>([]);
  const [editReason, setEditReason] = useState("");
  const [editError, setEditError] = useState("");

  // Delete confirmation modal state
  const [deletingUser, setDeletingUser] = useState<AdminUserDto | null>(null);
  const [deleteReason, setDeleteReason] = useState("");
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleteError, setDeleteError] = useState("");

  const accessToken = user ? getAccessToken() : null;

  const usersQuery = useQuery({
    queryKey: ["admin-users", tenantId, user?.userId, user?.role],
    queryFn: () => fetchAdminUsers(tenantId, accessToken ?? ""),
    enabled: Boolean(user && accessToken),
  });

  const auditQuery = useQuery({
    queryKey: ["admin-audit-logs", tenantId, user?.userId],
    queryFn: () => fetchAdminAuditLogs(tenantId, accessToken ?? "", 30),
    enabled: Boolean(user && accessToken && canReadAudit),
  });

  const invalidateTeamData = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-users", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["admin-overview", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["admin-audit-logs", tenantId] });
  };

  const quickRoleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: UserRole }) =>
      updateAdminUserRole(tenantId, getAccessToken() ?? "", userId, role),
    onSuccess: (updated) => {
      invalidateTeamData();
      showToast(`${updated.fullName} updated to ${formatRoleLabel(updated.role)}`);
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : "Could not update role");
    },
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createAdminUser(tenantId, getAccessToken() ?? "", {
        fullName: inviteName.trim(),
        email: inviteEmail.trim(),
        role: inviteRole,
        status: inviteStatus,
        ...(invitePassword ? { password: invitePassword } : {}),
        capabilityOverrides: inviteOverrides,
      }),
    onSuccess: (created) => {
      invalidateTeamData();
      setInviteOpen(false);
      setInviteName("");
      setInviteEmail("");
      setInviteRole("customer_service");
      setInviteStatus("invited");
      setInvitePassword("");
      setInviteOverrides([]);
      setInviteFieldErrors({});
      setInviteGeneralError("");
      showToast(`Added ${created.fullName} (${formatRoleLabel(created.role)})`);
    },
    onError: (err) => {
      if (err instanceof ApiProblemError) {
        setInviteFieldErrors(err.fieldErrors);
        setInviteGeneralError(
          Object.keys(err.fieldErrors).length === 0 ? err.message : ""
        );
      } else {
        setInviteGeneralError("Could not create this account. Please try again.");
      }
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      userId,
      payload,
    }: {
      userId: string;
      payload: {
        fullName?: string;
        role?: UserRole;
        status?: UserStatus;
        capabilityOverrides?: Permission[];
        resetAccess?: boolean;
        reason?: string;
      };
    }) => updateAdminUser(tenantId, getAccessToken() ?? "", userId, payload),
    onSuccess: (updated, vars) => {
      invalidateTeamData();
      if (vars.payload.resetAccess) {
        showToast(`Active sessions revoked and password reset issued for ${updated.fullName}`);
      } else if (vars.payload.status === "suspended") {
        showToast(`${updated.fullName} has been suspended`);
      } else {
        showToast(`Saved changes for ${updated.fullName}`);
      }
      setEditingUser(null);
      setDeletingUser(null);
      setEditError("");
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : "Could not save account changes.";
      setEditError(msg);
      showToast(msg);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({ userId, reason }: { userId: string; reason?: string }) =>
      deleteAdminUser(tenantId, getAccessToken() ?? "", userId, reason),
    onSuccess: (_res, vars) => {
      invalidateTeamData();
      const label = deletingUser?.fullName ?? vars.userId;
      setDeletingUser(null);
      setDeleteReason("");
      setDeleteConfirmText("");
      setDeleteError("");
      showToast(`Removed ${label} from team access`);
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : "Could not delete this account.";
      setDeleteError(msg);
    },
  });

  const allUsers = usersQuery.data?.users ?? [];
  const activeAdminCount = usersQuery.data?.activeAdminCount ?? 1;
  const capabilityCatalog = usersQuery.data?.capabilities ?? [];
  const groupedCapabilities = useMemo(
    () => groupCapabilities(capabilityCatalog),
    [capabilityCatalog]
  );

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allUsers.filter((acct) => {
      if (q && !acct.fullName.toLowerCase().includes(q) && !acct.email.toLowerCase().includes(q)) {
        return false;
      }
      if (roleFilter !== "all" && acct.role !== roleFilter) return false;
      if (statusFilter !== "all" && acct.status !== statusFilter) return false;
      return true;
    });
  }, [allUsers, searchQuery, roleFilter, statusFilter]);

  const openEditDrawer = (acct: AdminUserDto) => {
    setEditingUser(acct);
    setEditName(acct.fullName);
    setEditRole(acct.role);
    setEditStatus(acct.status ?? "active");
    setEditOverrides(acct.capabilityOverrides ?? []);
    setEditReason("");
    setEditError("");
  };

  const openDeleteModal = (acct: AdminUserDto) => {
    setDeletingUser(acct);
    setDeleteReason("");
    setDeleteConfirmText("");
    setDeleteError("");
  };

  const toggleOverride = (
    cap: Permission,
    current: Permission[],
    setter: (next: Permission[]) => void
  ) => {
    if (current.includes(cap)) setter(current.filter((c) => c !== cap));
    else setter([...current, cap]);
  };

  const handleInviteSubmit = (e: FormEvent) => {
    e.preventDefault();
    setInviteFieldErrors({});
    setInviteGeneralError("");
    createMutation.mutate();
  };

  const handleEditSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditError("");
    updateMutation.mutate({
      userId: editingUser.userId,
      payload: {
        fullName: editName.trim(),
        role: editRole,
        status: editStatus,
        capabilityOverrides: editOverrides,
        reason: editReason.trim() || undefined,
      },
    });
  };

  const isLastActiveAdmin = (acct: AdminUserDto) =>
    (acct.capabilityOverrides?.includes("users.manage") ?? false) &&
    (acct.status ?? "active") === "active" &&
    activeAdminCount <= 1;

  return (
    <section className="mt-6 space-y-6" data-testid="team-management-panel">
      {/* Header & Search/Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-sans text-lg font-semibold text-navy-deep">
            Team &amp; Access ({filteredUsers.length}
            {filteredUsers.length !== allUsers.length ? ` of ${allUsers.length}` : ""})
          </h2>
          <p className="mt-0.5 font-sans text-xs text-secondary">
            Invite staff, adjust role presets or custom permissions, and keep access tidy.
          </p>
        </div>

        <Can permission="users.manage">
          <Button
            type="button"
            variant="primary"
            size="sm"
            data-testid="team-invite-btn"
            onClick={() => {
              setInviteFieldErrors({});
              setInviteGeneralError("");
              setInviteOpen(true);
            }}
          >
            <UserPlus className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
            Add or invite member
          </Button>
        </Can>
      </div>

      {/* Filters */}
      <div className="grid gap-3 rounded-xl border border-line bg-surface p-3.5 sm:grid-cols-[1fr_180px_170px]">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name or email…"
            aria-label="Search team members by name or email"
            data-testid="team-search-input"
            className="h-9 bg-paper pl-9 text-sm"
          />
        </div>
        <select
          aria-label="Filter by role"
          data-testid="team-role-filter"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as "all" | UserRole)}
          className="h-9 rounded-lg border border-line-strong bg-paper px-3 font-sans text-xs font-semibold text-navy-deep focus:outline-2 focus:outline-navy"
        >
          <option value="all">All roles</option>
          <option value="customer">Customer</option>
          <option value="commercial_sourcing">Commercial / Sourcing</option>
          <option value="bd_marketing">BD / Marketing</option>
          <option value="customer_service">Customer Service</option>
          <option value="order_management">Order Management</option>
          <option value="operations_inventory">Ops / Inventory</option>
          <option value="logistics_finance">Logistics / Finance</option>
        </select>
        <select
          aria-label="Filter by account status"
          data-testid="team-status-filter"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as "all" | UserStatus)}
          className="h-9 rounded-lg border border-line-strong bg-paper px-3 font-sans text-xs font-semibold text-navy-deep focus:outline-2 focus:outline-navy"
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="invited">Invited</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      {/* Team Table */}
      {filteredUsers.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-10 text-center">
          <p className="font-sans text-sm font-medium text-navy-deep">
            No matching accounts found
          </p>
          <p className="mt-1 font-sans text-xs text-secondary">
            Try clearing your search or status filter to see everyone on the team.
          </p>
        </div>
      ) : (
        <Table className="min-w-[780px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Orders</TableHead>
              <TableHead>Assigned role</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredUsers.map((acct) => {
              const status: UserStatus = acct.status ?? "active";
              const statusMeta = STATUS_STYLES[status] ?? STATUS_STYLES.active;
              const isSelf = acct.userId === user?.userId;
              const protectedLastAdmin = isLastActiveAdmin(acct);
              const overrideCount = acct.capabilityOverrides?.length ?? 0;

              return (
                <TableRow key={acct.userId} data-testid={`team-row-${acct.email}`}>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-navy-deep">{acct.fullName}</span>
                      {isSelf && (
                        <span className="rounded-full border border-line-strong bg-cream px-2 py-0.5 text-[11px] font-semibold text-secondary">
                          You
                        </span>
                      )}
                      {overrideCount > 0 && (
                        <span className="tabular rounded-full border border-navy/20 bg-navy/8 px-2 py-0.5 text-[11px] font-semibold text-navy">
                          +{overrideCount} custom
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-secondary">{acct.email}</TableCell>
                  <TableCell>
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-sans text-xs font-semibold",
                        statusMeta.pillClass
                      )}
                    >
                      <span
                        className={cn("h-1.5 w-1.5 rounded-full", statusMeta.dotClass)}
                        aria-hidden="true"
                      />
                      {statusMeta.label}
                    </span>
                  </TableCell>
                  <TableCell className="tabular text-right text-secondary">
                    {acct.orderCount ?? 0}
                  </TableCell>
                  <TableCell>
                    {canManageRoles ? (
                      <select
                        aria-label={`Role for ${acct.fullName}`}
                        value={acct.role}
                        disabled={quickRoleMutation.isPending || protectedLastAdmin}
                        title={
                          protectedLastAdmin
                            ? "Add another active Administrator before changing this role."
                            : undefined
                        }
                        onChange={(e) =>
                          quickRoleMutation.mutate({
                            userId: acct.userId,
                            role: e.target.value as UserRole,
                          })
                        }
                        className="h-9 rounded-lg border border-line-strong bg-paper px-3 font-sans text-xs font-semibold text-navy-deep focus:outline-2 focus:outline-navy disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {([
                          "customer",
                          "commercial_sourcing",
                          "bd_marketing",
                          "customer_service",
                          "order_management",
                          "operations_inventory",
                          "logistics_finance",
                        ] as const).map((r) => (
                          <option key={r} value={r}>
                            {formatRoleLabel(r)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="font-semibold text-navy">
                        {formatRoleLabel(acct.role)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {canManageUsers && (
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Edit ${acct.fullName}`}
                          onClick={() => openEditDrawer(acct)}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={
                            updateMutation.isPending ||
                            (status !== "suspended" && (isSelf || protectedLastAdmin))
                          }
                          title={
                            isSelf
                              ? "You cannot suspend your own account"
                              : protectedLastAdmin
                                ? "At least one active Administrator must remain"
                                : undefined
                          }
                          aria-label={
                            status === "suspended"
                              ? `Reactivate ${acct.fullName}`
                              : `Suspend ${acct.fullName}`
                          }
                          onClick={() =>
                            updateMutation.mutate({
                              userId: acct.userId,
                              payload: {
                                status: status === "suspended" ? "active" : "suspended",
                                reason:
                                  status === "suspended"
                                    ? "Reactivated by administrator"
                                    : "Suspended from Team & Access",
                              },
                            })
                          }
                        >
                          {status === "suspended" ? (
                            <>
                              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              Reactivate
                            </>
                          ) : (
                            <>
                              <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                              Suspend
                            </>
                          )}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isSelf || protectedLastAdmin}
                          title={
                            isSelf
                              ? "You cannot delete your own account"
                              : protectedLastAdmin
                                ? "At least one active Administrator must remain"
                                : `Delete ${acct.fullName}`
                          }
                          aria-label={`Delete ${acct.fullName}`}
                          className="text-danger hover:bg-danger-bg hover:text-danger disabled:opacity-35"
                          onClick={() => openDeleteModal(acct)}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {/* Role Presets Reference */}
      {usersQuery.data?.roles && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {usersQuery.data.roles.map((r) => {
            const dotCount = (r.permissions ?? []).filter((p) => p.includes(".")).length;
            return (
              <div key={r.id} className="rounded-xl border border-line bg-surface p-4">
                <p className="font-sans text-sm font-semibold text-navy-deep">{r.label}</p>
                <p className="mt-1 font-sans text-xs leading-relaxed text-secondary">
                  {r.description}
                </p>
                <p className="tabular mt-2 font-sans text-xs font-medium text-muted">
                  {dotCount} {dotCount === 1 ? "capability" : "capabilities"} included
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Append-Only Audit Log Trail */}
      <Can permission="audit.read">
        <div
          className="rounded-xl border border-line bg-surface p-5"
          data-testid="admin-audit-log-panel"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-navy" strokeWidth={1.8} aria-hidden="true" />
              <h3 className="font-sans text-base font-semibold text-navy-deep">
                Recent activity log
              </h3>
            </div>
            <span className="tabular font-sans text-xs text-muted">
              {auditQuery.data?.totalCount ?? 0} recorded events
            </span>
          </div>

          {!auditQuery.data || auditQuery.data.entries.length === 0 ? (
            <p className="mt-4 font-sans text-xs text-secondary">
              Role changes, account suspensions, and stock adjustments will appear here automatically.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <Table className="min-w-[680px]">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>When</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Target</TableHead>
                    <TableHead>Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {auditQuery.data.entries.slice(0, 12).map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="tabular text-xs text-muted whitespace-nowrap">
                        {formatAuditTime(entry.createdAtUtc)}
                      </TableCell>
                      <TableCell className="text-xs font-medium text-navy-deep">
                        {entry.actorName}
                      </TableCell>
                      <TableCell>
                        <span className="rounded-full border border-line bg-cream px-2.5 py-0.5 font-sans text-xs font-semibold text-navy">
                          {AUDIT_ACTION_LABELS[entry.action] ?? entry.action}
                        </span>
                      </TableCell>
                      <TableCell className="text-xs font-medium text-ink">
                        {entry.targetLabel}
                      </TableCell>
                      <TableCell className="text-xs text-secondary">
                        {entry.reason || "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </Can>

      {/* Add / Invite User Modal */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent
          side="right"
          data-testid="team-invite-dialog"
          className="flex h-full w-full max-w-lg flex-col overflow-hidden border-l border-line bg-paper p-0"
        >
          <div className="border-b border-line px-6 py-5 pr-14">
            <DialogTitle className="font-serif text-2xl font-medium text-navy-deep">
              Add or invite team member
            </DialogTitle>
            <DialogDescription className="mt-1 font-sans text-xs text-secondary">
              Assign a role preset and optionally grant extra capabilities for this member.
            </DialogDescription>
          </div>

          <form onSubmit={handleInviteSubmit} className="flex flex-1 flex-col overflow-y-auto px-6 py-5">
            <div className="space-y-4">
              <div>
                <label htmlFor="invite-name" className="mb-1.5 block font-sans text-xs font-semibold text-ink">
                  Full name
                </label>
                <Input
                  id="invite-name"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="Rafiqul Islam"
                  required
                />
                {inviteFieldErrors.FullName && (
                  <p className="mt-1 text-xs text-danger">{inviteFieldErrors.FullName}</p>
                )}
              </div>

              <div>
                <label htmlFor="invite-email" className="mb-1.5 block font-sans text-xs font-semibold text-ink">
                  Work email
                </label>
                <Input
                  id="invite-email"
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="rafiq@zipgrip.com"
                  required
                />
                {inviteFieldErrors.Email && (
                  <p className="mt-1 text-xs text-danger">{inviteFieldErrors.Email}</p>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="invite-role" className="mb-1.5 block font-sans text-xs font-semibold text-ink">
                    Role preset
                  </label>
                  <select
                    id="invite-role"
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as UserRole)}
                    className="h-10 w-full rounded-lg border border-line-strong bg-surface px-3 font-sans text-sm font-medium text-navy-deep focus:outline-2 focus:outline-navy"
                  >
                    <option value="support">Support Staff</option>
                    <option value="manager">Store Manager</option>
                    <option value="admin">Administrator</option>
                    <option value="customer">Customer</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="invite-status" className="mb-1.5 block font-sans text-xs font-semibold text-ink">
                    Initial status
                  </label>
                  <select
                    id="invite-status"
                    value={inviteStatus}
                    onChange={(e) => setInviteStatus(e.target.value as "active" | "invited")}
                    className="h-10 w-full rounded-lg border border-line-strong bg-surface px-3 font-sans text-sm font-medium text-navy-deep focus:outline-2 focus:outline-navy"
                  >
                    <option value="invited">Invited (activates on first sign-in)</option>
                    <option value="active">Active immediately</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="invite-password" className="mb-1.5 block font-sans text-xs font-semibold text-ink">
                  Temporary password <span className="font-normal text-muted">(optional)</span>
                </label>
                <Input
                  id="invite-password"
                  type="password"
                  value={invitePassword}
                  onChange={(e) => setInvitePassword(e.target.value)}
                  placeholder="Leave blank to generate securely"
                />
                {inviteFieldErrors.Password && (
                  <p className="mt-1 text-xs text-danger">{inviteFieldErrors.Password}</p>
                )}
              </div>

              {groupedCapabilities.length > 0 && (
                <div className="rounded-xl border border-line bg-surface p-4">
                  <p className="font-sans text-xs font-semibold text-navy-deep">
                    Optional capability overrides
                  </p>
                  <p className="mt-0.5 font-sans text-xs text-secondary">
                    Grant individual permissions on top of the chosen role preset.
                  </p>
                  <div className="mt-3 space-y-3">
                    {groupedCapabilities.map(([group, caps]) => (
                      <div key={group}>
                        <p className="font-sans text-[11px] font-bold uppercase tracking-[0.08em] text-muted">
                          {group}
                        </p>
                        <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                          {caps.map((cap) => (
                            <label
                              key={cap.id}
                              className="flex cursor-pointer items-start gap-2 rounded-lg border border-line/70 bg-paper px-2.5 py-2 text-xs hover:border-navy/40"
                            >
                              <input
                                type="checkbox"
                                checked={inviteOverrides.includes(cap.id)}
                                onChange={() =>
                                  toggleOverride(cap.id, inviteOverrides, setInviteOverrides)
                                }
                                className="mt-0.5 accent-navy"
                              />
                              <span className="min-w-0">
                                <span className="block font-semibold text-ink">{cap.label}</span>
                                <span className="block text-[11px] text-muted">{cap.id}</span>
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {inviteGeneralError && (
                <p role="alert" className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger">
                  {inviteGeneralError}
                </p>
              )}
            </div>

            <div className="mt-6 flex items-center justify-end gap-2 border-t border-line pt-4">
              <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={createMutation.isPending}>
                {createMutation.isPending ? "Saving…" : "Save member"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Member Drawer */}
      <Dialog
        open={Boolean(editingUser)}
        onOpenChange={(open) => {
          if (!open) setEditingUser(null);
        }}
      >
        <DialogContent
          side="right"
          data-testid="team-edit-drawer"
          className="flex h-full w-full max-w-lg flex-col overflow-hidden border-l border-line bg-paper p-0"
        >
          {editingUser && (
            <>
              <div className="border-b border-line px-6 py-5 pr-14">
                <DialogTitle className="font-serif text-2xl font-medium text-navy-deep">
                  Edit member access
                </DialogTitle>
                <DialogDescription className="mt-1 font-sans text-xs text-secondary">
                  {editingUser.email}
                </DialogDescription>
              </div>

              <form onSubmit={handleEditSubmit} className="flex flex-1 flex-col overflow-y-auto px-6 py-5">
                <div className="space-y-4">
                  <div>
                    <label htmlFor="edit-name" className="mb-1.5 block font-sans text-xs font-semibold text-ink">
                      Full name
                    </label>
                    <Input
                      id="edit-name"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      required
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="edit-role" className="mb-1.5 block font-sans text-xs font-semibold text-ink">
                        Role preset
                      </label>
                      <select
                        id="edit-role"
                        value={editRole}
                        disabled={isLastActiveAdmin(editingUser)}
                        onChange={(e) => setEditRole(e.target.value as UserRole)}
                        className="h-10 w-full rounded-lg border border-line-strong bg-surface px-3 font-sans text-sm font-medium text-navy-deep focus:outline-2 focus:outline-navy disabled:opacity-60"
                      >
                        <option value="customer">Customer</option>
                        <option value="support">Support Staff</option>
                        <option value="manager">Store Manager</option>
                        <option value="admin">Administrator</option>
                      </select>
                    </div>

                    <div>
                      <label htmlFor="edit-status" className="mb-1.5 block font-sans text-xs font-semibold text-ink">
                        Account status
                      </label>
                      <select
                        id="edit-status"
                        value={editStatus}
                        disabled={
                          editingUser.userId === user?.userId || isLastActiveAdmin(editingUser)
                        }
                        onChange={(e) => setEditStatus(e.target.value as UserStatus)}
                        className="h-10 w-full rounded-lg border border-line-strong bg-surface px-3 font-sans text-sm font-medium text-navy-deep focus:outline-2 focus:outline-navy disabled:opacity-60"
                      >
                        <option value="active">Active</option>
                        <option value="invited">Invited</option>
                        <option value="suspended">Suspended</option>
                      </select>
                    </div>
                  </div>

                  {(editingUser.userId === user?.userId || isLastActiveAdmin(editingUser)) && (
                    <div className="flex items-start gap-2 rounded-lg border border-line bg-cream/70 px-3 py-2.5 text-xs text-secondary">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-navy" aria-hidden="true" />
                      <span>
                        {isLastActiveAdmin(editingUser)
                          ? "This is the only active Administrator account. Promote another Administrator before changing its role or suspending it."
                          : "To protect against accidental lockout, ask another Administrator to change your account status."}
                      </span>
                    </div>
                  )}

                  {groupedCapabilities.length > 0 && (
                    <div className="rounded-xl border border-line bg-surface p-4">
                      <p className="font-sans text-xs font-semibold text-navy-deep">
                        Capability overrides
                      </p>
                      <div className="mt-3 space-y-3">
                        {groupedCapabilities.map(([group, caps]) => (
                          <div key={group}>
                            <p className="font-sans text-[11px] font-bold uppercase tracking-[0.08em] text-muted">
                              {group}
                            </p>
                            <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                              {caps.map((cap) => (
                                <label
                                  key={cap.id}
                                  className="flex cursor-pointer items-start gap-2 rounded-lg border border-line/70 bg-paper px-2.5 py-2 text-xs hover:border-navy/40"
                                >
                                  <input
                                    type="checkbox"
                                    checked={editOverrides.includes(cap.id)}
                                    onChange={() =>
                                      toggleOverride(cap.id, editOverrides, setEditOverrides)
                                    }
                                    className="mt-0.5 accent-navy"
                                  />
                                  <span className="min-w-0">
                                    <span className="block font-semibold text-ink">{cap.label}</span>
                                    <span className="block text-[11px] text-muted">{cap.id}</span>
                                  </span>
                                </label>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <label htmlFor="edit-reason" className="mb-1.5 block font-sans text-xs font-semibold text-ink">
                      Audit note <span className="font-normal text-muted">(optional)</span>
                    </label>
                    <Input
                      id="edit-reason"
                      value={editReason}
                      onChange={(e) => setEditReason(e.target.value)}
                      placeholder="e.g. Shift lead promotion"
                    />
                  </div>

                  <div className="rounded-xl border border-line bg-cream/55 p-4">
                    <p className="font-sans text-xs font-semibold text-navy-deep">
                      Session &amp; credential recovery
                    </p>
                    <p className="mt-0.5 font-sans text-xs text-secondary">
                      Revoke all active sign-in sessions and issue a fresh password reset token.
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-3"
                      disabled={updateMutation.isPending}
                      onClick={() =>
                        updateMutation.mutate({
                          userId: editingUser.userId,
                          payload: {
                            resetAccess: true,
                            reason: editReason.trim() || "Administrator initiated access reset",
                          },
                        })
                      }
                    >
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      Reset access &amp; revoke sessions
                    </Button>
                  </div>

                  {editError && (
                    <p role="alert" className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger">
                      {editError}
                    </p>
                  )}
                </div>

                <div className="mt-6 flex items-center justify-end gap-2 border-t border-line pt-4">
                  <Button type="button" variant="outline" onClick={() => setEditingUser(null)}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" disabled={updateMutation.isPending}>
                    {updateMutation.isPending ? "Saving…" : "Save changes"}
                  </Button>
                </div>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete User Confirmation Modal (Recommends Suspend First) */}
      <Dialog
        open={Boolean(deletingUser)}
        onOpenChange={(open) => {
          if (!open) setDeletingUser(null);
        }}
      >
        <DialogContent
          side="center"
          data-testid="team-delete-modal"
          className="w-[calc(100%-1.5rem)] max-w-md rounded-2xl border border-line bg-paper p-6 shadow-[0_24px_70px_rgba(14,24,40,0.26)]"
        >
          {deletingUser && (
            <>
              <div className="flex items-start gap-3 pr-8">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-danger/30 bg-danger-bg text-danger">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <DialogTitle className="font-sans text-lg font-bold text-navy-deep">
                    Remove {deletingUser.fullName}?
                  </DialogTitle>
                  <DialogDescription className="mt-1 font-sans text-xs leading-relaxed text-secondary">
                    Suspending is usually safer because it blocks sign-in immediately while keeping
                    their account record intact. Permanent deletion cannot be undone.
                  </DialogDescription>
                </div>
              </div>

              <div className="mt-4 space-y-3">
                <div>
                  <label htmlFor="delete-reason" className="mb-1 block font-sans text-xs font-semibold text-ink">
                    Reason for removal
                  </label>
                  <Input
                    id="delete-reason"
                    value={deleteReason}
                    onChange={(e) => setDeleteReason(e.target.value)}
                    placeholder="e.g. Offboarded staff member"
                  />
                </div>
                <div>
                  <label htmlFor="delete-confirm" className="mb-1 block font-sans text-xs font-semibold text-ink">
                    Type <span className="font-mono text-danger">DELETE</span> to confirm
                  </label>
                  <Input
                    id="delete-confirm"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="DELETE"
                    autoComplete="off"
                  />
                </div>

                {deleteError && (
                  <p role="alert" className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger">
                    {deleteError}
                  </p>
                )}
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={updateMutation.isPending}
                  onClick={() =>
                    updateMutation.mutate({
                      userId: deletingUser.userId,
                      payload: {
                        status: "suspended",
                        reason: deleteReason.trim() || "Suspended instead of permanent removal",
                      },
                    })
                  }
                >
                  <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                  Suspend instead
                </Button>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setDeletingUser(null)}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    data-testid="confirm-delete-user-btn"
                    disabled={deleteConfirmText.trim() !== "DELETE" || deleteMutation.isPending}
                    className="bg-danger text-white hover:bg-danger/90"
                    onClick={() =>
                      deleteMutation.mutate({
                        userId: deletingUser.userId,
                        reason: deleteReason.trim() || "Removed by administrator",
                      })
                    }
                  >
                    {deleteMutation.isPending ? "Removing…" : "Delete permanently"}
                  </Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
