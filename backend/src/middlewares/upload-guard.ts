import type { RequestHandler } from "express";
import type { RoleCode } from "@prisma/client";
import { AppError } from "../utils/app-error";
import { hasAnyEventScopedRole, isSystemAdmin } from "../utils/event-scope";
import { createResourceAdmission } from "./resource-admission";
import { delegateQuota } from "../security/quota-context";
export { createUploadRateLimiter } from "../config/rate-limit";

export function authorizeOperationalUpload(roles: RoleCode[]): RequestHandler {
  return (request, _response, next) => {
    const actor = request.auth?.user;
    if (!actor || isSystemAdmin(actor) || !hasAnyEventScopedRole(actor, roles)) {
      return next(new AppError(403, "You are not assigned to an event with upload access for this action."));
    }
    next();
  };
}

// Applied only after authenticate and cheap record/role preflight. Retain the
// existing thirty-submission allowance, but bound simultaneous allocations.
export const uploadRateLimiter = delegateQuota("upload");

export function createUploadAdmission(maxConcurrent = 2): RequestHandler {
  return createResourceAdmission(maxConcurrent, "Uploads are busy. Please retry shortly.");
}

export const uploadAdmission = createUploadAdmission();
