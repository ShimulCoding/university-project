import type { LucideIcon } from "lucide-react";
import {
  Archive,
  BadgeCheck,
  BriefcaseBusiness,
  CalendarDays,
  ClipboardCheck,
  Coins,
  Files,
  Globe2,
  LayoutDashboard,
  Landmark,
  ReceiptText,
  ShieldCheck,
  ShieldEllipsis,
  UsersRound,
  WalletCards,
} from "lucide-react";

import type { AppRole } from "@/types";

export const publicNavigation = [
  { href: "/", label: "Overview" },
  { href: "/events", label: "Public events" },
  { href: "/financial-summaries", label: "Financial summaries" },
] as const;

export type DashboardNavigationItem = {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Pages of one kind stand together under this heading. */
  group?: string;
  roles: AppRole[];
};

export const dashboardNavigation: DashboardNavigationItem[] = [
  { href: "/dashboard", label: "Overview", description: "What needs you now", icon: LayoutDashboard, roles: ["SYSTEM_ADMIN"] },
  { href: "/dashboard/events", label: "Events and teams", description: "Create events, choose their teams and publish them", icon: CalendarDays, roles: ["SYSTEM_ADMIN"] },
  { href: "/dashboard/users", label: "Accounts and roles", description: "Create, find and suspend accounts", icon: ShieldCheck, roles: ["SYSTEM_ADMIN"] },
  { href: "/dashboard/complaints", label: "Complaints", description: "Answer general complaints and read the events' ones", icon: ShieldEllipsis, roles: ["SYSTEM_ADMIN"] },
  { href: "/dashboard/audit", label: "Audit log", description: "Who did what, and when", icon: Archive, roles: ["SYSTEM_ADMIN"] },
];

const organizers: AppRole[] = ["EVENT_ADMIN", "EVENT_MANAGEMENT_USER"];
const moneyReaders: AppRole[] = [...organizers, "FINANCIAL_CONTROLLER", "ORGANIZATIONAL_APPROVER"];

/** Pages of one event's workspace. The `href` follows /dashboard/events/[slug]. */
export const eventDashboardNavigation: DashboardNavigationItem[] = [
  { href: "", label: "Overview", description: "What waits for you, and how the event stands", icon: LayoutDashboard, roles: [...moneyReaders, "COMPLAINT_REVIEW_AUTHORITY"] },
  { href: "/approvals", label: "Approvals", description: "Budgets and requests that need your decision", icon: ClipboardCheck, roles: ["ORGANIZATIONAL_APPROVER"] },
  { href: "/registrations", label: "Registrations", description: "Who registered and who has paid", icon: UsersRound, group: "Students", roles: [...organizers, "FINANCIAL_CONTROLLER"] },
  { href: "/payments", label: "Student payments", description: "Check the payment proofs students send", icon: BadgeCheck, group: "Students", roles: ["EVENT_ADMIN", "FINANCIAL_CONTROLLER"] },
  { href: "/complaints", label: "Complaints", description: "Read and answer students' complaints", icon: ShieldEllipsis, group: "Students", roles: ["EVENT_ADMIN", "ORGANIZATIONAL_APPROVER", "COMPLAINT_REVIEW_AUTHORITY"] },
  { href: "/budgets", label: "Budget", description: "What the event plans to spend", icon: WalletCards, group: "Money", roles: moneyReaders },
  { href: "/funding-requests", label: "Funding requests", description: "Ask the society for money", icon: Landmark, group: "Money", roles: moneyReaders },
  { href: "/expense-requests", label: "Expense requests", description: "Ask before spending", icon: BriefcaseBusiness, group: "Money", roles: moneyReaders },
  { href: "/expense-records", label: "Expenses", description: "What was really spent, with receipts", icon: ReceiptText, group: "Money", roles: moneyReaders },
  { href: "/income-records", label: "Other income", description: "Sponsors, donations and other money besides student fees", icon: Coins, group: "Money", roles: ["EVENT_ADMIN", "FINANCIAL_CONTROLLER"] },
  { href: "/reconciliation", label: "Final accounts", description: "Close the books after the event", icon: Files, group: "After the event", roles: moneyReaders },
  { href: "/publications", label: "Public summary", description: "Show everybody where the money went", icon: Globe2, group: "After the event", roles: moneyReaders },
];
