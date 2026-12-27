import { RoleCode } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";

import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validate-request";
import { asyncHandler } from "../../utils/async-handler";
import { getRequestMetadata } from "../../utils/request-metadata";
import { studentRosterService } from "./student-roster.service";

const importRosterSchema = z.object({ body: z.object({ text: z.string().max(1_800_000), mode: z.enum(["add", "replace"]) }) });

const router = Router();
router.use(authenticate, authorize(RoleCode.SYSTEM_ADMIN));

router.get("/", asyncHandler(async (_request, response) => { response.json({ roster: await studentRosterService.summary() }); }));
router.post("/import", validateRequest(importRosterSchema), asyncHandler(async (request, response) => {
  response.json({ roster: await studentRosterService.importRoster(request.auth!.user, request.body, getRequestMetadata(request)) });
}));
router.post("/clear", asyncHandler(async (request, response) => {
  response.json({ roster: await studentRosterService.clear(request.auth!.user, getRequestMetadata(request)) });
}));

export { router as studentRosterRouter };
