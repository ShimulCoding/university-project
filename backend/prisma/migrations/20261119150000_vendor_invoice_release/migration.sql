-- An invoice whose payments are all voided is released, so its number can be recorded again correctly.
ALTER TABLE "VendorInvoice" ADD COLUMN "voidedAt" TIMESTAMP(3);

DROP INDEX "VendorInvoice_vendorId_normalizedInvoiceNumber_key";
CREATE INDEX "VendorInvoice_vendorId_normalizedInvoiceNumber_idx" ON "VendorInvoice"("vendorId", "normalizedInvoiceNumber");

-- Partial unique index Prisma cannot express.
CREATE UNIQUE INDEX "VendorInvoice_active_normalizedInvoiceNumber" ON "VendorInvoice"("vendorId", "normalizedInvoiceNumber") WHERE "voidedAt" IS NULL;
