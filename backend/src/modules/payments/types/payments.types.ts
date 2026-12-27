import type { IncomeSourceType, PaymentProofState } from "@prisma/client";

import type { PaginationInput } from "../../../utils/pagination";

export type SubmitPaymentProofInput = {
  externalChannel: string;
  transactionReference?: string | undefined;
  referenceText?: string | undefined;
  amount?: string | undefined;
};

export type PaymentVerificationQueueFilters = PaginationInput & {
  eventId?: string | undefined;
  eventIds?: string[] | undefined;
  search?: string | undefined;
  /** Without a state only proofs that wait for a decision are listed. */
  state?: PaymentProofState | "ALL" | undefined;
};

export type ReopenPaymentProofInput = {
  reason: string;
};

export type PaymentProofDecisionInput = {
  decision: "APPROVE" | "REJECT";
  remark?: string | undefined;
};

export type CreateIncomeRecordInput = {
  eventId: string;
  sourceType: IncomeSourceType;
  sourceLabel: string;
  amount: string;
  referenceText?: string | undefined;
  collectedAt?: Date | undefined;
};

export type IncomeRecordFilters = PaginationInput & {
  eventId?: string | undefined;
  eventIds?: string[] | undefined;
  search?: string | undefined;
};

export type VoidIncomeRecordInput = {
  reason: string;
};
