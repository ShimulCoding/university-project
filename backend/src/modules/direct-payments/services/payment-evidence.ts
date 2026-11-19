import { ExpenseRecordState } from "@prisma/client";
import type { Prisma } from "@prisma/client";

// Call after the payment is voided. Document rows stay as history; releasing their hashes lets the
// true files back onto the corrected payment. An invoice with an active payment is never released.
export async function releaseVoidedPaymentEvidence(
  tx: Prisma.TransactionClient,
  payment: { id: string; vendorInvoiceId: string | null },
) {
  const proofs = await tx.supportingDocument.updateMany({
    where: { expenseRecordId: payment.id, contentSha256: { not: null } },
    data: { contentSha256: null },
  });
  const { vendorInvoiceId } = payment;
  if (!vendorInvoiceId) return { releasedProofHashes: proofs.count, releasedInvoice: false };

  const activePayments = await tx.expenseRecord.count({
    where: { vendorInvoiceId, state: { not: ExpenseRecordState.VOIDED } },
  });
  if (activePayments > 0) return { releasedProofHashes: proofs.count, releasedInvoice: false };

  await tx.vendorInvoice.update({ where: { id: vendorInvoiceId }, data: { voidedAt: new Date() } });
  await tx.supportingDocument.updateMany({
    where: { vendorInvoiceId, contentSha256: { not: null } },
    data: { contentSha256: null },
  });
  return { releasedProofHashes: proofs.count, releasedInvoice: true };
}
