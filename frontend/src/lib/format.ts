import type {
  BadgeTone,
  BudgetState,
  ComplaintState,
  EventStatus,
  ExpenseRecordState,
  IncomeState,
  PaymentProofState,
  PublicEvent,
  PublicSummaryStatus,
  ReconciliationState,
  RegistrationPaymentState,
  RegistrationWindowState,
  RequestState,
} from "@/types";

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dhaka",
  day: "2-digit",
  month: "short",
  year: "numeric",
});

const dateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dhaka",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatDate(value: string | null | undefined) {
  if (!value) {
    return "Not specified";
  }

  return dateFormatter.format(new Date(value));
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) {
    return "Not available";
  }

  return dateTimeFormatter.format(new Date(value));
}

export function formatMoney(value: string | number) {
  if (typeof value === "string" && /^-?\d+(\.\d{1,2})?$/.test(value)) {
    const negative = value.startsWith("-");
    const [whole = "0", fraction = ""] = value.replace(/^-/, "").split(".");
    const grouped = new Intl.NumberFormat("en-US").format(BigInt(whole));
    return `৳ ${negative ? "-" : ""}${grouped}.${fraction.padEnd(2, "0")}`;
  }
  const amount = Number(value);

  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);

  return `৳ ${formatted}`;
}

export function formatFileSize(value: number) {
  if (value < 1024) {
    return `${value} B`;
  }

  if (value < 1024 * 1024) {
    return `${(value / 1024).toFixed(1)} KB`;
  }

  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export function sumExactMoney(values: readonly string[]) {
  const total = values.reduce((sum, value) => {
    const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value);
    if (!match) throw new Error("Invalid monetary value.");
    const amount = BigInt(match[2]!) * 100n + BigInt((match[3] ?? "").padEnd(2, "0"));
    return sum + (match[1] ? -amount : amount);
  }, 0n);
  const absolute = total < 0n ? -total : total;
  return `${total < 0n ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}

const stateLabels: Record<string, string> = {
  PAYMENT_PENDING: "Not paid yet",
  PENDING_VERIFICATION: "Payment being checked",
  PUBLISHED: "Open to students",
  REGISTRATION_CLOSED: "Registration closed",
  ROUTED: "Passed to a colleague",
  ESCALATED: "With the System Admin",
  RESOLVED: "Answered",
};

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

/** A stored time as the value of a date-and-time field, always in Bangladesh time. */
export function toDateTimeInput(value: string | null) {
  return value ? new Date(new Date(value).getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 16) : "";
}

export function fromDateTimeInput(value: string) {
  return value ? new Date(`${value}:00+06:00`).toISOString() : null;
}

/** "Free", an amount, or null when the organizers have not said. */
export function formatFee(fee: string | null) {
  if (fee === null) return null;
  return Number(fee) === 0 ? "Free" : formatMoney(fee);
}

/** "12 Jan 2027, 09:00 – 17:00", or both dates when the event runs longer. */
export function formatSchedule(startsAt: string | null, endsAt: string | null) {
  if (!startsAt) return "Date to be announced";
  const start = formatDateTime(startsAt);
  if (!endsAt) return start;
  const sameDay = formatDate(startsAt) === formatDate(endsAt);
  return `${start} – ${sameDay ? formatDateTime(endsAt).split(", ").at(-1) : formatDateTime(endsAt)}`;
}

export function formatEnumLabel(value: string) {
  const roleLabels: Record<string, string> = {
    SYSTEM_ADMIN: "System Admin", EVENT_ADMIN: "Event Admin", FINANCIAL_CONTROLLER: "Finance Controller",
    ORGANIZATIONAL_APPROVER: "Approver", EVENT_MANAGEMENT_USER: "Event Manager",
    GENERAL_STUDENT: "Student", COMPLAINT_REVIEW_AUTHORITY: "Complaint Reviewer",
  };
  if (roleLabels[value]) return roleLabels[value];
  if (stateLabels[value]) return stateLabels[value];
  return value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function getEventStatusTone(status: EventStatus): BadgeTone {
  switch (status) {
    case "PUBLISHED":
    case "IN_PROGRESS":
      return "info";
    case "COMPLETED":
    case "CLOSED":
      return "success";
    case "REGISTRATION_CLOSED":
      return "warning";
    default:
      return "neutral";
  }
}

export function getWindowStateTone(state: RegistrationWindowState): BadgeTone {
  switch (state) {
    case "OPEN":
      return "success";
    case "UPCOMING":
      return "info";
    case "CLOSED":
      return "warning";
    default:
      return "neutral";
  }
}

export function getPaymentStateTone(
  state: RegistrationPaymentState | PaymentProofState,
): BadgeTone {
  switch (state) {
    case "VERIFIED":
      return "success";
    case "PENDING_VERIFICATION":
      return "warning";
    case "REJECTED":
      return "danger";
    default:
      return "neutral";
  }
}

export function getComplaintStateTone(state: ComplaintState): BadgeTone {
  switch (state) {
    case "RESOLVED":
    case "CLOSED":
      return "success";
    case "UNDER_REVIEW":
    case "ROUTED":
      return "info";
    case "ESCALATED":
      return "warning";
    default:
      return "neutral";
  }
}

export function getBudgetStateTone(state: BudgetState): BadgeTone {
  switch (state) {
    case "APPROVED":
      return "success";
    case "SUBMITTED":
      return "info";
    case "REVISED":
      return "warning";
    default:
      return "neutral";
  }
}

export function getRequestStateTone(state: RequestState): BadgeTone {
  switch (state) {
    case "APPROVED":
      return "success";
    case "SUBMITTED":
    case "PENDING_REVIEW":
      return "info";
    case "RETURNED":
      return "warning";
    case "REJECTED":
      return "danger";
    default:
      return "neutral";
  }
}

export function getExpenseRecordStateTone(state: ExpenseRecordState): BadgeTone {
  switch (state) {
    case "SETTLED":
      return "success";
    case "VOIDED":
      return "danger";
    default:
      return "warning";
  }
}

export function getIncomeStateTone(state: IncomeState): BadgeTone {
  switch (state) {
    case "VERIFIED":
      return "success";
    case "REJECTED":
      return "danger";
    default:
      return "warning";
  }
}

export function getReconciliationStateTone(state: ReconciliationState): BadgeTone {
  switch (state) {
    case "FINALIZED":
      return "success";
    case "REVIEWED":
      return "info";
    default:
      return "warning";
  }
}

export function getPublicSummaryStateTone(state: PublicSummaryStatus): BadgeTone {
  return state === "PUBLISHED" ? "success" : "warning";
}

export function isRegistrationOpen(event: PublicEvent) {
  return event.status === "PUBLISHED" && event.registrationWindow.state === "OPEN" && event.seatsRemaining !== 0;
}

/** Whether a paid amount covers the fee. Null when there is nothing to compare. */
export function compareWithFee(amount: string | null, fee: string | null): { text: string; tone: "success" | "warning" | "danger" } | null {
  if (amount === null || fee === null || Number(fee) === 0) return null;
  const difference = sumExactMoney([amount, `-${fee}`]);
  if (Number(difference) === 0) return { text: "Exactly the fee", tone: "success" };
  return difference.startsWith("-")
    ? { text: `${formatMoney(difference.slice(1))} less than the fee`, tone: "danger" }
    : { text: `${formatMoney(difference)} more than the fee`, tone: "warning" };
}

/** Where an event's registration stands, in words a student understands. */
export function describeRegistration(event: PublicEvent): { label: string; tone: BadgeTone; detail: string | null } {
  const { opensAt, closesAt, state } = event.registrationWindow;
  if (event.status === "IN_PROGRESS") return { label: "Happening now", tone: "info", detail: null };
  if (event.status === "COMPLETED" || event.status === "CLOSED") return { label: "Finished", tone: "neutral", detail: null };
  if (state === "UPCOMING") return { label: "Registration opens soon", tone: "info", detail: `Opens ${formatDateTime(opensAt)}` };
  if (state !== "OPEN") return { label: "Registration closed", tone: "warning", detail: null };
  if (event.seatsRemaining === 0) return { label: "Full", tone: "warning", detail: "No seats left at the moment" };
  return {
    label: "Registration open",
    tone: "success",
    detail: [
      event.seatsRemaining === null ? null : `${event.seatsRemaining} ${event.seatsRemaining === 1 ? "seat" : "seats"} left`,
      closesAt ? `closes ${formatDateTime(closesAt)}` : null,
    ].filter(Boolean).join(", ") || null,
  };
}

export function sumMoney(values: Array<string | number | null | undefined>) {
  return values.reduce<number>((total, value) => total + Number(value ?? 0), 0);
}
