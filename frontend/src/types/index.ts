export type AppRole =
  | "SYSTEM_ADMIN"
  | "EVENT_ADMIN"
  | "FINANCIAL_CONTROLLER"
  | "ORGANIZATIONAL_APPROVER"
  | "EVENT_MANAGEMENT_USER"
  | "GENERAL_STUDENT"
  | "COMPLAINT_REVIEW_AUTHORITY";

export type AccountStatus = "ACTIVE" | "INACTIVE" | "SUSPENDED";

export type EventStatus =
  | "DRAFT"
  | "PUBLISHED"
  | "REGISTRATION_CLOSED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CLOSED"
  | "ARCHIVED";

export type RegistrationWindowState = "UNAVAILABLE" | "UPCOMING" | "OPEN" | "CLOSED";

export type RegistrationPaymentState =
  | "PAYMENT_PENDING"
  | "PENDING_VERIFICATION"
  | "VERIFIED"
  | "REJECTED";

export type PaymentProofState = "PENDING_VERIFICATION" | "VERIFIED" | "REJECTED";

export type ComplaintState =
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "ROUTED"
  | "ESCALATED"
  | "RESOLVED"
  | "CLOSED";

export type ReconciliationState = "DRAFT" | "REVIEWED" | "FINALIZED";

export type BudgetState = "DRAFT" | "SUBMITTED" | "APPROVED" | "REVISED";

export type RequestState =
  | "DRAFT"
  | "SUBMITTED"
  | "PENDING_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "RETURNED";

export type ExpenseRecordState = "RECORDED" | "SETTLED" | "VOIDED";

export type IncomeSourceType = "SPONSOR" | "DONATION" | "UNIVERSITY_SUPPORT" | "MANUAL_OTHER";

export type IncomeState = "RECORDED" | "VERIFIED" | "REJECTED";

export type ApprovalEntityType = "BUDGET_REQUEST" | "EXPENSE_REQUEST";

export type ApprovalDecisionType = "APPROVED" | "REJECTED" | "RETURNED";

export type PublicSummaryStatus = "DRAFT" | "PUBLISHED";

export type PublicFinancialSummaryBreakdownLine = {
  key: string;
  label: string;
  segment: string;
  amount: string;
  recordCount: number;
};

export type BadgeTone = "neutral" | "info" | "success" | "warning" | "danger";

export type EventRoleAssignment = {
  eventId: string;
  roleCode: AppRole;
  assignedAt: string;
  event: {
    id: string;
    title: string;
    slug: string;
    status: EventStatus;
  };
};

export type StudentRosterSummary = {
  entries: number;
  withoutEmail: number;
  updatedAt: string | null;
};

export type UserProfile = {
  mfaEnrolled?: boolean;
  id: string;
  fullName: string;
  email: string;
  studentId: string | null;
  batch: string | null;
  department: string | null;
  section: string | null;
  status: string;
  roles: AppRole[];
  eventRoles: EventRoleAssignment[];
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PublicEvent = {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  status: EventStatus;
  capacity: number | null;
  registeredCount: number;
  seatsRemaining: number | null;
  venue: string | null;
  /** Null: the organizers have not stated a fee. "0.00": the event is free. */
  registrationFee: string | null;
  contactInfo: string | null;
  registrationWindow: {
    opensAt: string | null;
    closesAt: string | null;
    state: RegistrationWindowState;
  };
  schedule: {
    startsAt: string | null;
    endsAt: string | null;
  };
  createdAt: string;
  updatedAt: string;
};

export type PublicFinancialSummary = {
  id: string;
  status: PublicSummaryStatus;
  publishedAt: string | null;
  totals: {
    collected: string;
    spent: string;
    closingBalance: string;
  };
  event: {
    id: string;
    title: string;
    slug: string;
    status: EventStatus;
  };
  reconciliation: {
    reportId: string;
    status: ReconciliationState;
    finalizedAt: string | null;
  };
  payload: {
    basis: "FINALIZED_RECONCILIATION";
    summaryOnly: true;
    breakdown: {
      registrationIncome: string;
      manualIncome: string;
      settledExpense: string;
    };
    incomeBreakdown: PublicFinancialSummaryBreakdownLine[];
    expenseBreakdown: PublicFinancialSummaryBreakdownLine[];
    budgetBreakdown: PublicFinancialSummaryBreakdownLine[];
  } | null;
};

export type SupportingDocumentSummary = {
  id: string;
  category: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  viewPath: string;
};

export type RegistrationEventSummary = {
  id: string;
  title: string;
  slug: string;
  status: EventStatus;
  registrationOpensAt: string | null;
  registrationClosesAt: string | null;
  startsAt: string | null;
  endsAt: string | null;
  capacity: number | null;
  venue: string | null;
  registrationFee: string | null;
  paymentInstructions: string | null;
  contactInfo: string | null;
};

export type RemovedRegistration = {
  id: string;
  registrationCode: string;
  cancelledAt: string;
  cancelReason: string;
  event: { id: string; title: string; slug: string };
};

/** One row of the event team's participant list. */
export type EventRegistration = Omit<RegistrationRecord, "paymentProofs" | "canCancel"> & {
  participant: ActorSummary | null;
  paymentProofCount: number;
  canRemove: boolean;
  latestPaymentProof: {
    id: string;
    state: PaymentProofState;
    submittedAt: string;
    reviewedAt: string | null;
    amount: string | null;
    transactionReference: string | null;
  } | null;
};

export type RegistrationPaymentProof = {
  id: string;
  externalChannel: string;
  transactionReference: string | null;
  referenceText: string | null;
  amount: string | null;
  state: PaymentProofState;
  submittedAt: string;
  reviewedAt: string | null;
  reviewerRemark: string | null;
  hasDocument?: boolean;
  documentCount?: number;
  documents?: SupportingDocumentSummary[];
};

export type RegistrationRecord = {
  id: string;
  registrationCode: string;
  paymentState: RegistrationPaymentState;
  /** False when the event is free. */
  paymentRequired: boolean;
  participantName: string;
  studentId: string;
  email: string;
  phone: string | null;
  createdAt: string;
  updatedAt: string;
  event: RegistrationEventSummary;
  paymentProofs: RegistrationPaymentProof[];
  canCancel?: boolean;
};

/** authorRole is null when the student wrote it. */
export type ComplaintMessage = {
  id: string;
  body: string;
  createdAt: string;
  authorRole: AppRole | null;
  author: ActorSummary | null;
};

export type ComplaintRoutingSummary = {
  id: string;
  state: ComplaintState;
  createdAt: string;
  note: string | null;
  fromRole: {
    id: string;
    code: AppRole;
    name: string;
  } | null;
  toRole: {
    id: string;
    code: AppRole;
    name: string;
  } | null;
  routedBy: {
    id: string;
    fullName: string;
    email: string;
  } | null;
};

export type ComplaintRecord = {
  id: string;
  /** Short number people can say on the phone, such as CMP-1A2B3C4D. */
  reference: string;
  subject: string;
  description: string;
  state: ComplaintState;
  createdAt: string;
  updatedAt: string;
  aboutEventTeam: boolean;
  withSystemAdmin: boolean;
  event: EventSummary | null;
  submittedBy: ActorSummary | null;
  evidence: SupportingDocumentSummary[];
  messages: ComplaintMessage[];
  routingHistory: ComplaintRoutingSummary[];
  /** Only for reviewers: what this person may do now. */
  review?: { canAct: boolean; passTo: AppRole[] };
};

export type ComplaintListItem = {
  id: string;
  reference: string;
  subject: string;
  state: ComplaintState;
  createdAt: string;
  updatedAt: string;
  event: EventSummary | null;
  messageCount: number;
  evidenceCount: number;
  lastMessage: { fromReviewer: boolean; createdAt: string } | null;
};

export type ApiValidationIssues = {
  fieldErrors?: Record<string, string[] | undefined>;
  formErrors?: string[];
};

export type ActorSummary = {
  id: string;
  fullName: string;
  email: string;
};

export type EventSummary = {
  id: string;
  title: string;
  slug: string;
  status: EventStatus;
};

export type ManagedEvent = PublicEvent & {
  paymentInstructions: string | null;
  createdBy: ActorSummary | null;
  teamMembers: Array<{
    id: string;
    roleCode: AppRole;
    assignedAt: string;
    user: ActorSummary & { status: AccountStatus };
  }>;
};

export type EventTaskCode =
  | "PAYMENTS_TO_CHECK"
  | "DECISIONS_TO_MAKE"
  | "COMPLAINTS_TO_ANSWER"
  | "BUDGET_TO_MAKE"
  | "BUDGET_TO_SEND"
  | "BUDGET_TO_CORRECT"
  | "FUNDING_REQUESTS_TO_CORRECT"
  | "EXPENSE_REQUESTS_TO_CORRECT"
  | "INCOME_TO_CONFIRM"
  | "EXPENSES_TO_RECORD"
  | "EXPENSES_TO_SETTLE"
  | "REPORT_TO_MAKE"
  | "REPORT_TO_REVIEW"
  | "REPORT_TO_FINALIZE"
  | "REPORT_TO_PUBLISH";

export type EventMoney = { budget: string | null; income: string; spent: string; committed: string };

export type EventWork = { tasks: Array<{ code: EventTaskCode; count: number }>; money: EventMoney | null };

export type PaymentVerificationQueueItem = {
  id: string;
  state: PaymentProofState;
  externalChannel: string;
  transactionReference: string | null;
  referenceText: string | null;
  amount: string | null;
  submittedAt: string;
  registration: {
    id: string;
    registrationCode: string;
    paymentState: RegistrationPaymentState;
    participantName: string;
    studentId: string;
    email: string;
    phone: string | null;
    participant: ActorSummary | null;
  };
  event: EventSummary;
  expectedAmount: string | null;
  /** Other registrations with the same transaction number. Null: in an event you cannot see. */
  sameReference: Array<{ registrationCode: string; participantName: string; state: PaymentProofState } | null>;
  documents: SupportingDocumentSummary[];
  reviewedAt?: string | null;
  reviewerRemark?: string | null;
  reviewedBy?: ActorSummary | null;
};

export type IncomeRecord = {
  id: string;
  sourceType: IncomeSourceType;
  sourceLabel: string;
  amount: string;
  state: IncomeState;
  referenceText: string | null;
  collectedAt: string | null;
  createdAt: string;
  updatedAt: string;
  event: EventSummary;
  recordedBy: ActorSummary | null;
  verifiedBy: ActorSummary | null;
  documents: SupportingDocumentSummary[];
};

export type BudgetItem = {
  id: string;
  category: string;
  label: string;
  amount: string;
  notes: string | null;
};

export type BudgetRecord = {
  id: string;
  version: number;
  title: string | null;
  state: BudgetState;
  totalAmount: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  event: EventSummary;
  createdBy: ActorSummary | null;
  approvedBy: ActorSummary | null;
  approvedAt: string | null;
  /** The Approver's last decision about this version. */
  decision: { state: "APPROVED" | "REVISED"; comment: string | null; decidedAt: string; decidedBy: ActorSummary | null } | null;
  items: BudgetItem[];
};

export type ApprovalDecisionRecord = {
  id: string;
  entityType: ApprovalEntityType;
  decision: ApprovalDecisionType;
  comment: string | null;
  createdAt: string;
  actor: ActorSummary;
};

export type BudgetRequestRecord = {
  id: string;
  amount: string;
  purpose: string;
  justification: string | null;
  state: RequestState;
  createdAt: string;
  updatedAt: string;
  event: EventSummary;
  requestedBy: ActorSummary | null;
  documents: SupportingDocumentSummary[];
  approvalDecisions: ApprovalDecisionRecord[];
};

export type ExpenseRecordSummary = {
  id: string;
  amount: string;
  category: string;
  state: ExpenseRecordState;
  paidAt: string | null;
  createdAt: string;
};

export type ExpenseRequestRecord = {
  id: string;
  amount: string;
  category: string;
  purpose: string;
  justification: string | null;
  state: RequestState;
  createdAt: string;
  updatedAt: string;
  event: EventSummary;
  requestedBy: ActorSummary | null;
  documents: SupportingDocumentSummary[];
  approvalDecisions: ApprovalDecisionRecord[];
  expenseRecords: ExpenseRecordSummary[];
};

export type ExpenseRecord = {
  id: string;
  amount: string;
  category: string;
  description: string;
  state: ExpenseRecordState;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
  event: EventSummary;
  recordedBy: ActorSummary | null;
  expenseRequest: {
    id: string;
    amount: string;
    category: string;
    purpose: string;
    state: RequestState;
    requestedBy: ActorSummary | null;
  } | null;
  documents: SupportingDocumentSummary[];
};

export type ApprovalQueueItem = {
  entityType: ApprovalEntityType | "BUDGET";
  entityId: string;
  state: RequestState;
  amount: string;
  createdAt: string;
  updatedAt: string;
  event: EventSummary;
  requestedBy: ActorSummary | null;
  documentCount: number;
  decisionCount: number;
  summary:
    | {
        purpose: string;
        justification: string | null;
      }
    | {
        category: string | null;
        purpose: string;
        justification: string | null;
      };
};

export type ComplaintQueueItem = ComplaintListItem & {
  submittedBy: ActorSummary | null;
  aboutEventTeam: boolean;
  withSystemAdmin: boolean;
};

export type ReconciliationBreakdown = {
  verifiedRegistrationIncome: string;
  manualIncome: string;
  settledExpense: string;
  verifiedPaymentProofCount: number;
  verifiedPaymentProofsMissingAmount: number;
  manualIncomeRecordCount: number;
  unverifiedManualIncomeRecordCount: number;
  settledExpenseRecordCount: number;
  pendingExpenseRecordCount: number;
  approvedExpenseRequestsWithoutSettledRecord: number;
};

export type ReconciliationBreakdownLine = PublicFinancialSummaryBreakdownLine;

export type ReconciliationWarning = {
  code: string;
  severity: "info" | "warning";
  message: string;
  count?: number;
};

export type ReconciliationSummarySnapshot = {
  id: string;
  status: PublicSummaryStatus;
  publishedAt: string | null;
};

export type ReconciliationReport = {
  id: string;
  status: ReconciliationState;
  totalIncome: string;
  totalExpense: string;
  closingBalance: string;
  isStale: boolean;
  staleReason: string | null;
  staledAt: string | null;
  warnings: ReconciliationWarning[];
  breakdown: ReconciliationBreakdown;
  incomeBreakdown?: ReconciliationBreakdownLine[];
  expenseBreakdown?: ReconciliationBreakdownLine[];
  createdAt: string;
  finalizedAt: string | null;
  event: EventSummary;
  generatedBy: ActorSummary | null;
  reviewedBy: ActorSummary | null;
  publicSummarySnapshots: ReconciliationSummarySnapshot[];
};

export type AuditLogRecord = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  context: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  route: string | null;
  method: string | null;
  createdAt: string;
  actor: ActorSummary | null;
};
