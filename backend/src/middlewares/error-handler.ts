import { Prisma } from "@prisma/client";
import type { NextFunction, Request, Response } from "express";
import { MulterError } from "multer";
import { ZodError } from "zod";
import { AppError } from "../utils/app-error";
import { logInternalFailure } from "../utils/security-logging";
import { validationIssues } from "../utils/validation-issues";

const internalError = "Something went wrong on our side. Please try again in a moment.";

export function errorHandler(
  error: unknown,
  _request: Request,
  response: Response,
  _next: NextFunction,
) {
  if (response.headersSent) { _next(error); return; }
  if (error instanceof ZodError) {
    response.status(400).json({
      message: "Validation failed.",
      issues: validationIssues(error),
    });
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const statusCode = { P2002: 409, P2003: 409, P2025: 404, P2034: 409 }[error.code] ?? 500;

    response.status(statusCode).json({
      message:
        error.code === "P2002"
          ? "This is already in use by another record."
          : statusCode === 404 ? "This no longer exists." : statusCode === 409 ? "Somebody else just changed this. Reload the page and try again." : internalError,
    });
    return;
  }

  if (error instanceof MulterError) {
    response.status(error.code === "LIMIT_FILE_SIZE" ? 400 : 422).json({
      message:
        error.code === "LIMIT_FILE_SIZE"
          ? "The file is too large."
          : "The file could not be uploaded.",
    });
    return;
  }

  if (error instanceof AppError) {
    response.status(error.statusCode).json({ message: error.statusCode < 500 ? error.message : internalError });
    return;
  }
  const bodyError = error as { type?: string } | null;
  if (bodyError?.type === "entity.parse.failed") {
    response.status(400).json({ message: "Request body contains invalid JSON." });
    return;
  }
  if (bodyError?.type === "entity.too.large") {
    response.status(413).json({ message: "This is too much to send at once." });
    return;
  }
  logInternalFailure("api.failure", response.locals.requestId);
  response.status(500).json({ message: internalError });
}
