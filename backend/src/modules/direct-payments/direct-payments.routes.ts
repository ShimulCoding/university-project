import { Router } from "express";

import { authenticate } from "../../middlewares/authenticate";
import { validateRequest } from "../../middlewares/validate-request";
import { asyncHandler } from "../../utils/async-handler";
import { directPaymentsController } from "./direct-payments.controller";
import {
  checkVendorSchema,
  decideVendorSchema,
  eventIdParamSchema,
  proposeVendorSchema,
} from "./direct-payments.validation";

const router = Router();

// Authorization is enforced per event in the services. There are no PATCH routes because payout details are immutable.
router.use(authenticate);

router.get("/events/:eventId/vendors", validateRequest(eventIdParamSchema), asyncHandler(directPaymentsController.listVendors));
router.post("/events/:eventId/vendors", validateRequest(proposeVendorSchema), asyncHandler(directPaymentsController.proposeVendor));
router.post("/event-vendors/:eventVendorId/check", validateRequest(checkVendorSchema), asyncHandler(directPaymentsController.checkVendor));
router.post("/event-vendors/:eventVendorId/decision", validateRequest(decideVendorSchema), asyncHandler(directPaymentsController.decideVendor));

export { router as directPaymentsRouter };
