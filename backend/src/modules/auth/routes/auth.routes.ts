import { Router } from "express";
import { RoleCode } from "@prisma/client";
import { authorize } from "../../../middlewares/authorize";
import { requireLocalBootstrap } from "../../../middlewares/local-bootstrap";

import { authenticate } from "../../../middlewares/authenticate";
import { validateRequest } from "../../../middlewares/validate-request";
import { authRateLimiter, signUpRateLimiter, loginRateLimiter, sessionRateLimiter, mfaRateLimiter, ownAccountRateLimiter, recoveryRateLimiter } from "../../../config/rate-limit";
import { asyncHandler } from "../../../utils/async-handler";
import { authController } from "../controllers/auth.controller";
import {
  bootstrapAdminSchema,
  eventTeamLoginSchema,
  forgotPasswordSchema,
  internalLoginSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  updateEmailSchema,
  mfaVerificationSchema,
  mfaEnrollmentSchema,
  mfaGrantSchema,
  changePasswordSchema,
  passwordLinkSchema,
} from "../validations/auth.validation";

const router = Router();

router.use((_request, response, next) => { response.setHeader("Cache-Control", "private, no-store"); next(); });
router.post("/mfa/enrollment-grants", authenticate, authorize(RoleCode.SYSTEM_ADMIN), mfaRateLimiter, validateRequest(mfaGrantSchema), asyncHandler(authController.issueMfaEnrollmentGrant));
router.post("/password-links", authenticate, authorize(RoleCode.SYSTEM_ADMIN), mfaRateLimiter, validateRequest(passwordLinkSchema), asyncHandler(authController.issuePasswordLink));
router.post("/mfa/start-enrollment", mfaRateLimiter, validateRequest(mfaEnrollmentSchema), asyncHandler(authController.startMfaEnrollment));
router.post("/mfa/verify", mfaRateLimiter, validateRequest(mfaVerificationSchema), asyncHandler(authController.verifyMfa));

router.post(
  "/bootstrap-admin",
  requireLocalBootstrap,
  authRateLimiter,
  validateRequest(bootstrapAdminSchema),
  asyncHandler(authController.bootstrapAdmin),
);
router.post(
  "/register",
  signUpRateLimiter,
  validateRequest(registerSchema),
  asyncHandler(authController.register),
);
router.post(
  "/login",
  loginRateLimiter,
  validateRequest(loginSchema),
  asyncHandler(authController.login),
);
router.post(
  "/internal-login",
  loginRateLimiter,
  validateRequest(internalLoginSchema),
  asyncHandler(authController.internalLogin),
);
router.post(
  "/event-team-login",
  loginRateLimiter,
  validateRequest(eventTeamLoginSchema),
  asyncHandler(authController.eventTeamLogin),
);
router.post(
  "/forgot-password",
  recoveryRateLimiter,
  validateRequest(forgotPasswordSchema),
  asyncHandler(authController.forgotPassword),
);
router.post(
  "/reset-password",
  recoveryRateLimiter,
  validateRequest(resetPasswordSchema),
  asyncHandler(authController.resetPassword),
);
router.post("/refresh", sessionRateLimiter, asyncHandler(authController.refresh));
router.post(
  "/logout",
  sessionRateLimiter,
  asyncHandler(authController.logout),
);
router.get("/me", authenticate, asyncHandler(authController.getCurrentUser));
router.patch(
  "/update-email",
  authenticate,
  ownAccountRateLimiter,
  validateRequest(updateEmailSchema),
  asyncHandler(authController.updateEmail),
);
router.post(
  "/change-password",
  authenticate,
  ownAccountRateLimiter,
  validateRequest(changePasswordSchema),
  asyncHandler(authController.changePassword),
);

export { router as authRouter };
