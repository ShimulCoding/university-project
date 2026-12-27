import { Router } from "express";

import { RoleCode } from "@prisma/client";

import { authenticate } from "../../../middlewares/authenticate";
import { authorize } from "../../../middlewares/authorize";
import { validateRequest } from "../../../middlewares/validate-request";
import { asyncHandler } from "../../../utils/async-handler";
import { usersController } from "../controllers/users.controller";
import {
  createUserSchema,
  listUsersSchema,
  updateUserStatusSchema,
  updateUserProfileSchema,
  updateOwnProfileSchema,
  userIdParamSchema,
} from "../validations/users.validation";

const router = Router();

router.use(authenticate);

router.get("/me", asyncHandler(usersController.getCurrentUser));
router.patch("/me", validateRequest(updateOwnProfileSchema), asyncHandler(usersController.updateOwnProfile));
router.get(
  "/",
  authorize(RoleCode.SYSTEM_ADMIN),
  validateRequest(listUsersSchema),
  asyncHandler(usersController.listUsers),
);
router.get(
  "/:userId",
  authorize(RoleCode.SYSTEM_ADMIN),
  validateRequest(userIdParamSchema),
  asyncHandler(usersController.getUserById),
);
router.post(
  "/",
  authorize(RoleCode.SYSTEM_ADMIN),
  validateRequest(createUserSchema),
  asyncHandler(usersController.createUser),
);
router.patch(
  "/:userId/profile",
  authorize(RoleCode.SYSTEM_ADMIN),
  validateRequest(updateUserProfileSchema),
  asyncHandler(usersController.updateProfile),
);
router.patch(
  "/:userId/status",
  authorize(RoleCode.SYSTEM_ADMIN),
  validateRequest(updateUserStatusSchema),
  asyncHandler(usersController.updateStatus),
);

export { router as usersRouter };
