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
