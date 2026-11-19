import { RoleCode } from "@prisma/client";
import { Router } from "express";
import multer from "multer";

import { uploadRules } from "../../config/uploads";

import { authenticate } from "../../middlewares/authenticate";
import { authorizeOperationalUpload, uploadAdmission, uploadRateLimiter } from "../../middlewares/upload-guard";
import { validateRequest } from "../../middlewares/validate-request";
import { asyncHandler } from "../../utils/async-handler";
import { requireFinancialRequestKey } from "../../utils/financial-idempotency";
import { directPaymentsController } from "./direct-payments.controller";
import { cashAdvancesService } from "./services/cash-advances.service";
import { assertQuotationUploadAccess } from "./services/expense-routes.service";
import {
  addCashLineSchema,
  addQuotationSchema,
  cashAdvanceIdParamSchema,
  cashLineIdParamSchema,
  checkCashLineSchema,
  checkVendorSchema,
  closeOutSchema,
  decideVendorSchema,
  eventIdParamSchema,
  issueCashAdvanceSchema,
  paymentIdParamSchema,
  proposeVendorSchema,
  quotationIdParamSchema,
  recordCashReturnSchema,
  recordPaymentSchema,
  rejectPaymentSchema,
  sendBackCashAdvanceSchema,
  setRouteSchema,
  settleCashAdvanceSchema,
} from "./direct-payments.validation";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fields: 10, parts: 12, fieldSize: 16 * 1024, files: 1, fileSize: uploadRules.SUPPORTING_DOCUMENT.maxFileSizeBytes },
});
const paymentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fields: 12, parts: 14, fieldSize: 16 * 1024, files: 2, fileSize: uploadRules.SUPPORTING_DOCUMENT.maxFileSizeBytes },
});

// Authorization is enforced per event in the services. There are no PATCH routes because payout details are immutable.
router.use(authenticate);

router.get("/events/:eventId/vendors", validateRequest(eventIdParamSchema), asyncHandler(directPaymentsController.listVendors));
router.post("/events/:eventId/vendors", validateRequest(proposeVendorSchema), asyncHandler(directPaymentsController.proposeVendor));
router.post("/event-vendors/:eventVendorId/check", validateRequest(checkVendorSchema), asyncHandler(directPaymentsController.checkVendor));
router.post("/event-vendors/:eventVendorId/decision", validateRequest(decideVendorSchema), asyncHandler(directPaymentsController.decideVendor));
router.patch("/expense-requests/:expenseRequestId/route", validateRequest(setRouteSchema), asyncHandler(directPaymentsController.setRoute));
router.post(
  "/expense-requests/:expenseRequestId/quotations",
  authorizeOperationalUpload([RoleCode.EVENT_ADMIN, RoleCode.EVENT_MANAGEMENT_USER]),
  asyncHandler(async (request, _response, next) => {
    await assertQuotationUploadAccess(request.auth!.user, String(request.params.expenseRequestId));
    next();
  }),
  uploadRateLimiter,
  uploadAdmission,
  upload.single("document"),
  validateRequest(addQuotationSchema),
  asyncHandler(directPaymentsController.addQuotation),
);
router.delete("/quotations/:quotationId", validateRequest(quotationIdParamSchema), asyncHandler(directPaymentsController.deleteQuotation));
router.post("/expense-requests/:expenseRequestId/close-out", validateRequest(closeOutSchema), asyncHandler(directPaymentsController.closeOut));
router.post(
  "/payments",
  authorizeOperationalUpload([RoleCode.FINANCIAL_CONTROLLER]),
  requireFinancialRequestKey,
  uploadRateLimiter,
  uploadAdmission,
  paymentUpload.fields([{ name: "invoiceDocument", maxCount: 1 }, { name: "paymentProof", maxCount: 1 }]),
  validateRequest(recordPaymentSchema),
  asyncHandler(directPaymentsController.recordPayment),
);
router.post("/payments/:expenseRecordId/confirm", validateRequest(paymentIdParamSchema), asyncHandler(directPaymentsController.confirmPayment));
router.post("/payments/:expenseRecordId/reject", validateRequest(rejectPaymentSchema), asyncHandler(directPaymentsController.rejectPayment));

router.get("/events/:eventId/cash-advances", validateRequest(eventIdParamSchema), asyncHandler(directPaymentsController.listCashAdvances));
router.post("/cash-advances", validateRequest(issueCashAdvanceSchema), asyncHandler(directPaymentsController.issueCashAdvance));
router.get("/cash-advances/:cashAdvanceId", validateRequest(cashAdvanceIdParamSchema), asyncHandler(directPaymentsController.getCashAdvance));
router.post(
  "/cash-advances/:cashAdvanceId/lines",
  // The custodian is known only from the advance, so this one check replaces the role-only upload guard.
  asyncHandler(async (request, _response, next) => {
    await cashAdvancesService.assertReceiptUploadAccess(request.auth!.user, String(request.params.cashAdvanceId));
    next();
  }),
  uploadRateLimiter,
  uploadAdmission,
  upload.single("receipt"),
  validateRequest(addCashLineSchema),
  asyncHandler(directPaymentsController.addCashLine),
);
router.delete("/cash-advance-lines/:lineId", validateRequest(cashLineIdParamSchema), asyncHandler(directPaymentsController.removeCashLine));
router.post("/cash-advances/:cashAdvanceId/submit", validateRequest(cashAdvanceIdParamSchema), asyncHandler(directPaymentsController.submitCashAdvance));
router.post("/cash-advance-lines/:lineId/check", validateRequest(checkCashLineSchema), asyncHandler(directPaymentsController.checkCashLine));
router.post("/cash-advances/:cashAdvanceId/return", validateRequest(recordCashReturnSchema), asyncHandler(directPaymentsController.recordCashReturn));
router.post("/cash-advances/:cashAdvanceId/send-back", validateRequest(sendBackCashAdvanceSchema), asyncHandler(directPaymentsController.sendBackCashAdvance));
router.post("/cash-advances/:cashAdvanceId/settle", validateRequest(settleCashAdvanceSchema), asyncHandler(directPaymentsController.settleCashAdvance));

export { router as directPaymentsRouter };
