import type { PaginationInput } from "../../../utils/pagination";

export type AuditMetadata = {
  ipAddress?: string | undefined;
  userAgent?: string | undefined;
  route?: string | undefined;
  method?: string | undefined;
};

export type CreateAuditLogInput = AuditMetadata & {
  actorId?: string | undefined;
  eventId?: string | undefined;
  action: string;
  entityType: string;
  entityId: string;
  summary?: string | undefined;
  context?: Record<string, unknown> | undefined;
};

export type AuditFilters = PaginationInput & {
  /** Part of a person's name or email, of the summary, or a complete record number. */
  search?: string | undefined;
  /** First part of the action, such as "payments". */
  area?: string | undefined;
  eventId?: string | undefined;
  actorId?: string | undefined;
  entityType?: string | undefined;
  entityId?: string | undefined;
  limit?: number | undefined;
};
