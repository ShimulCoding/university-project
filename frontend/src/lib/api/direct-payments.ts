// Browser-side calls for the direct payment screens. The server-side vendor list lives in internal.ts.
import type { ExpenseRoute, VendorPayoutMethod } from "@/types";
import { apiFetchClient, patchJson, postFormData, postJson } from "@/lib/api/client";

const base = "/direct-payments";

export type ProposeVendorInput = {
  legalName: string;
  contactPhone: string;
  payoutMethod: VendorPayoutMethod;
  payoutAccountNumber: string;
  payoutAccountName: string;
  bankName?: string;
  bankBranch?: string;
};

export function proposeVendor(eventId: string, input: ProposeVendorInput) {
  return postJson(`${base}/events/${eventId}/vendors`, input);
}

export function checkVendor(eventVendorId: string, input: { outcome: "CONFIRMED" | "REJECTED"; note: string }) {
  return postJson(`${base}/event-vendors/${eventVendorId}/check`, input);
}

export function decideVendor(eventVendorId: string, input: { decision: "APPROVED" | "REJECTED"; note?: string }) {
  return postJson(`${base}/event-vendors/${eventVendorId}/decision`, input);
}

export function setExpenseRoute(
  expenseRequestId: string,
  input: { route: ExpenseRoute; eventVendorId?: string; lowestQuoteJustification?: string },
) {
  return patchJson(`${base}/expense-requests/${expenseRequestId}/route`, input);
}

export function addQuotation(expenseRequestId: string, formData: FormData) {
  return postFormData(`${base}/expense-requests/${expenseRequestId}/quotations`, formData);
}

export function deleteQuotation(quotationId: string) {
  return apiFetchClient(`${base}/quotations/${quotationId}`, { method: "DELETE" });
}

export function confirmPayment(expenseRecordId: string) {
  return postJson(`${base}/payments/${expenseRecordId}/confirm`, {});
}

export function rejectPayment(expenseRecordId: string, reason: string) {
  return postJson(`${base}/payments/${expenseRecordId}/reject`, { reason });
}

export function closeOutRequest(expenseRequestId: string, reason: string) {
  return postJson(`${base}/expense-requests/${expenseRequestId}/close-out`, { reason });
}

export function issueCashAdvance(input: { expenseRequestId: string; custodianId: string; issueReference: string }) {
  return postJson(`${base}/cash-advances`, input);
}

export function addCashLine(cashAdvanceId: string, formData: FormData) {
  return postFormData(`${base}/cash-advances/${cashAdvanceId}/lines`, formData);
}

export function removeCashLine(lineId: string) {
  return apiFetchClient(`${base}/cash-advance-lines/${lineId}`, { method: "DELETE" });
}

export function submitCashAdvance(cashAdvanceId: string) {
  return postJson(`${base}/cash-advances/${cashAdvanceId}/submit`, {});
}

export function checkCashLine(lineId: string, input: { outcome: "CONFIRMED" | "NOT_CONFIRMED" | "UNREACHABLE"; note?: string }) {
  return postJson(`${base}/cash-advance-lines/${lineId}/check`, input);
}

export function recordCashReturn(cashAdvanceId: string, input: { returnedAmount: string; returnReference: string }) {
  return postJson(`${base}/cash-advances/${cashAdvanceId}/return`, input);
}

export function sendBackCashAdvance(cashAdvanceId: string, note: string) {
  return postJson(`${base}/cash-advances/${cashAdvanceId}/send-back`, { note });
}

export function settleCashAdvance(
  cashAdvanceId: string,
  lineDecisions: Array<{ lineId: string; accepted: boolean; note?: string }>,
) {
  return postJson(`${base}/cash-advances/${cashAdvanceId}/settle`, { lineDecisions });
}
