-- CreateEnum
CREATE TYPE "VendorPayoutMethod" AS ENUM ('BANK_TRANSFER', 'BKASH', 'NAGAD');
-- CreateEnum
CREATE TYPE "ExpensePaymentMethod" AS ENUM ('BANK_TRANSFER', 'BKASH', 'NAGAD', 'CASH_ADVANCE');
-- CreateEnum
CREATE TYPE "EventVendorState" AS ENUM ('PROPOSED', 'FINANCE_CHECKED', 'APPROVED', 'REJECTED');
-- CreateEnum
CREATE TYPE "ExpenseRoute" AS ENUM ('VENDOR', 'CASH_ADVANCE');
-- CreateEnum
CREATE TYPE "CashAdvanceState" AS ENUM ('ISSUED', 'SUBMITTED', 'RETURNED_FOR_CORRECTION', 'SETTLED');
-- CreateEnum
CREATE TYPE "ReceiptCheckOutcome" AS ENUM ('PENDING', 'CONFIRMED', 'NOT_CONFIRMED', 'UNREACHABLE');
-- CreateEnum
CREATE TYPE "CashLineState" AS ENUM ('SUBMITTED', 'ACCEPTED', 'REJECTED');
-- AlterEnum
ALTER TYPE "FinancialOperation" ADD VALUE 'VENDOR_PAYMENT_CREATE';
-- AlterTable
ALTER TABLE "Complaint" ADD COLUMN     "expenseRecordId" TEXT;
-- AlterTable
-- Existing events stay uncontrolled; only events created after this migration default to controlled.
ALTER TABLE "Event" ADD COLUMN "directPaymentRequired" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Event" ALTER COLUMN "directPaymentRequired" SET DEFAULT true;
-- AlterTable
ALTER TABLE "ExpenseRecord" ADD COLUMN     "cashAdvanceLineId" TEXT,
ADD COLUMN     "confirmedAt" TIMESTAMP(3),
ADD COLUMN     "confirmedById" TEXT,
ADD COLUMN     "normalizedTransactionReference" TEXT,
ADD COLUMN     "paymentMethod" "ExpensePaymentMethod",
ADD COLUMN     "transactionReference" TEXT,
ADD COLUMN     "vendorInvoiceId" TEXT;
-- AlterTable
ALTER TABLE "ExpenseRequest" ADD COLUMN     "closedOutAt" TIMESTAMP(3),
ADD COLUMN     "closedOutById" TEXT,
ADD COLUMN     "closedOutReason" TEXT,
ADD COLUMN     "eventVendorId" TEXT,
ADD COLUMN     "lowestQuoteJustification" TEXT,
ADD COLUMN     "route" "ExpenseRoute";
-- AlterTable
ALTER TABLE "SupportingDocument" ADD COLUMN     "cashAdvanceLineId" TEXT,
ADD COLUMN     "contentSha256" CHAR(64),
ADD COLUMN     "expenseQuotationId" TEXT,
ADD COLUMN     "vendorInvoiceId" TEXT;
-- CreateTable
CREATE TABLE "Vendor" (
    "id" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "contactPhone" TEXT NOT NULL,
    "payoutMethod" "VendorPayoutMethod" NOT NULL,
    "payoutAccountNumber" TEXT NOT NULL,
    "payoutAccountName" TEXT NOT NULL,
    "bankName" TEXT,
    "bankBranch" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Vendor_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "EventVendor" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "state" "EventVendorState" NOT NULL DEFAULT 'PROPOSED',
    "proposedById" TEXT,
    "checkedById" TEXT,
    "checkNote" TEXT,
    "checkedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "decisionNote" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EventVendor_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "ExpenseQuotation" (
    "id" TEXT NOT NULL,
    "expenseRequestId" TEXT NOT NULL,
    "supplierName" TEXT NOT NULL,
    "normalizedSupplierName" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "selected" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExpenseQuotation_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "VendorInvoice" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "expenseRequestId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "normalizedInvoiceNumber" TEXT NOT NULL,
    "invoiceDate" DATE NOT NULL,
    "totalAmount" DECIMAL(12,2) NOT NULL,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VendorInvoice_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "CashAdvance" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "expenseRequestId" TEXT NOT NULL,
    "custodianId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "state" "CashAdvanceState" NOT NULL DEFAULT 'ISSUED',
    "issuedById" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issueReference" TEXT NOT NULL,
    "returnedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "returnReference" TEXT,
    "returnReceivedById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "settledById" TEXT,
    "settledAt" TIMESTAMP(3),
    CONSTRAINT "CashAdvance_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "CashAdvanceLine" (
    "id" TEXT NOT NULL,
    "cashAdvanceId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "merchantName" TEXT NOT NULL,
    "merchantPhone" TEXT NOT NULL,
    "normalizedMerchantPhone" TEXT NOT NULL,
    "receiptNumber" TEXT,
    "normalizedReceiptNumber" TEXT,
    "receiptDate" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "drawnAt" TIMESTAMP(3),
    "checkSelected" BOOLEAN NOT NULL DEFAULT false,
    "checkOutcome" "ReceiptCheckOutcome" NOT NULL DEFAULT 'PENDING',
    "checkNote" TEXT,
    "checkedById" TEXT,
    "checkedAt" TIMESTAMP(3),
    "state" "CashLineState" NOT NULL DEFAULT 'SUBMITTED',
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CashAdvanceLine_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "Vendor_payoutMethod_payoutAccountNumber_key" ON "Vendor"("payoutMethod", "payoutAccountNumber");
-- CreateIndex
CREATE UNIQUE INDEX "EventVendor_eventId_vendorId_key" ON "EventVendor"("eventId", "vendorId");
-- CreateIndex
CREATE UNIQUE INDEX "ExpenseQuotation_expenseRequestId_normalizedSupplierName_key" ON "ExpenseQuotation"("expenseRequestId", "normalizedSupplierName");
-- CreateIndex
CREATE INDEX "VendorInvoice_eventId_idx" ON "VendorInvoice"("eventId");
-- CreateIndex
CREATE INDEX "VendorInvoice_expenseRequestId_idx" ON "VendorInvoice"("expenseRequestId");
-- CreateIndex
CREATE UNIQUE INDEX "VendorInvoice_vendorId_normalizedInvoiceNumber_key" ON "VendorInvoice"("vendorId", "normalizedInvoiceNumber");
-- CreateIndex
CREATE UNIQUE INDEX "CashAdvance_expenseRequestId_key" ON "CashAdvance"("expenseRequestId");
-- CreateIndex
CREATE INDEX "CashAdvance_eventId_idx" ON "CashAdvance"("eventId");
-- CreateIndex
CREATE INDEX "CashAdvance_custodianId_idx" ON "CashAdvance"("custodianId");
-- CreateIndex
CREATE INDEX "CashAdvanceLine_cashAdvanceId_idx" ON "CashAdvanceLine"("cashAdvanceId");
-- CreateIndex
CREATE UNIQUE INDEX "ExpenseRecord_cashAdvanceLineId_key" ON "ExpenseRecord"("cashAdvanceLineId");
-- CreateIndex
CREATE INDEX "ExpenseRecord_vendorInvoiceId_idx" ON "ExpenseRecord"("vendorInvoiceId");
-- CreateIndex
CREATE INDEX "ExpenseRequest_eventVendorId_idx" ON "ExpenseRequest"("eventVendorId");
-- CreateIndex
CREATE UNIQUE INDEX "SupportingDocument_expenseQuotationId_key" ON "SupportingDocument"("expenseQuotationId");
-- CreateIndex
CREATE UNIQUE INDEX "SupportingDocument_vendorInvoiceId_key" ON "SupportingDocument"("vendorInvoiceId");
-- CreateIndex
CREATE UNIQUE INDEX "SupportingDocument_cashAdvanceLineId_key" ON "SupportingDocument"("cashAdvanceLineId");
-- AddForeignKey
ALTER TABLE "ExpenseRequest" ADD CONSTRAINT "ExpenseRequest_eventVendorId_fkey" FOREIGN KEY ("eventVendorId") REFERENCES "EventVendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "ExpenseRequest" ADD CONSTRAINT "ExpenseRequest_closedOutById_fkey" FOREIGN KEY ("closedOutById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "ExpenseRecord" ADD CONSTRAINT "ExpenseRecord_vendorInvoiceId_fkey" FOREIGN KEY ("vendorInvoiceId") REFERENCES "VendorInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "ExpenseRecord" ADD CONSTRAINT "ExpenseRecord_cashAdvanceLineId_fkey" FOREIGN KEY ("cashAdvanceLineId") REFERENCES "CashAdvanceLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "ExpenseRecord" ADD CONSTRAINT "ExpenseRecord_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "SupportingDocument" ADD CONSTRAINT "SupportingDocument_expenseQuotationId_fkey" FOREIGN KEY ("expenseQuotationId") REFERENCES "ExpenseQuotation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "SupportingDocument" ADD CONSTRAINT "SupportingDocument_vendorInvoiceId_fkey" FOREIGN KEY ("vendorInvoiceId") REFERENCES "VendorInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "SupportingDocument" ADD CONSTRAINT "SupportingDocument_cashAdvanceLineId_fkey" FOREIGN KEY ("cashAdvanceLineId") REFERENCES "CashAdvanceLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "Complaint" ADD CONSTRAINT "Complaint_expenseRecordId_fkey" FOREIGN KEY ("expenseRecordId") REFERENCES "ExpenseRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "EventVendor" ADD CONSTRAINT "EventVendor_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "EventVendor" ADD CONSTRAINT "EventVendor_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "ExpenseQuotation" ADD CONSTRAINT "ExpenseQuotation_expenseRequestId_fkey" FOREIGN KEY ("expenseRequestId") REFERENCES "ExpenseRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "VendorInvoice" ADD CONSTRAINT "VendorInvoice_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "VendorInvoice" ADD CONSTRAINT "VendorInvoice_expenseRequestId_fkey" FOREIGN KEY ("expenseRequestId") REFERENCES "ExpenseRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "VendorInvoice" ADD CONSTRAINT "VendorInvoice_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "VendorInvoice" ADD CONSTRAINT "VendorInvoice_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "CashAdvance" ADD CONSTRAINT "CashAdvance_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "CashAdvance" ADD CONSTRAINT "CashAdvance_expenseRequestId_fkey" FOREIGN KEY ("expenseRequestId") REFERENCES "ExpenseRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "CashAdvance" ADD CONSTRAINT "CashAdvance_custodianId_fkey" FOREIGN KEY ("custodianId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "CashAdvanceLine" ADD CONSTRAINT "CashAdvanceLine_cashAdvanceId_fkey" FOREIGN KEY ("cashAdvanceId") REFERENCES "CashAdvance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Partial unique indexes Prisma cannot express.
CREATE UNIQUE INDEX "ExpenseRecord_active_transaction_reference" ON "ExpenseRecord"("paymentMethod", "normalizedTransactionReference") WHERE "normalizedTransactionReference" IS NOT NULL AND "state" <> 'VOIDED';
CREATE UNIQUE INDEX "SupportingDocument_evidence_sha256" ON "SupportingDocument"("contentSha256") WHERE "contentSha256" IS NOT NULL AND ("vendorInvoiceId" IS NOT NULL OR "cashAdvanceLineId" IS NOT NULL OR "expenseRecordId" IS NOT NULL);
CREATE UNIQUE INDEX "CashAdvance_one_open_per_custodian" ON "CashAdvance"("custodianId") WHERE "state" <> 'SETTLED';
CREATE UNIQUE INDEX "CashAdvanceLine_merchant_receipt" ON "CashAdvanceLine"("normalizedMerchantPhone", "normalizedReceiptNumber") WHERE "normalizedReceiptNumber" IS NOT NULL;
