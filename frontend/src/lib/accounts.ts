import type { AccountStatus, UserProfile } from "@/types";
import { formatEnumLabel } from "@/lib/format";

/** The lists a System Admin can choose under Show. */
export const accountKinds = [
  { value: "", label: "Everybody" },
  { value: "TEAM", label: "Event teams" },
  { value: "ADMIN", label: "System Admins" },
  { value: "STUDENT", label: "Students" },
  { value: "BLOCKED", label: "Cannot sign in" },
];

const statuses: Record<AccountStatus, { label: string; meaning: string }> = {
  ACTIVE: { label: "Active", meaning: "Can sign in." },
  INACTIVE: { label: "Closed", meaning: "Cannot sign in, for example because the person left. Everything they did stays on record." },
  SUSPENDED: { label: "Suspended", meaning: "Cannot sign in for now, for example while something is being looked into." },
};

export const accountStatusOptions = Object.entries(statuses).map(([value, { label }]) => ({ value, label }));

export function accountStatus(status: string) {
  return statuses[status as AccountStatus] ?? { label: status, meaning: "" };
}

/** "Student 2211000", "Finance Controller, Approver" or "No role yet". */
export function describeAccount(user: Pick<UserProfile, "roles" | "eventRoles" | "studentId">) {
  const roles = [...new Set([...user.roles, ...user.eventRoles.map((assignment) => assignment.roleCode)])]
    .map((role) => (role === "GENERAL_STUDENT" && user.studentId ? `Student ${user.studentId}` : formatEnumLabel(role)));
  return roles.join(", ") || "No role yet";
}
