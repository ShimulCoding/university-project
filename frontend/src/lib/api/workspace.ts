import { cache } from "react";

import { getEventRolesForEvent, isSystemAdmin } from "@/lib/access";
import { apiFetchServer } from "@/lib/api/server";
import { ApiError } from "@/lib/api/shared";
import { getCurrentUser } from "@/lib/api/student";
import type { AppRole, EventWork, ManagedEvent } from "@/types";

/** Null when the event does not exist or is not open to this person. */
export const getManagedEvent = cache(async (slug: string) => {
  try {
    return (await apiFetchServer<{ event: ManagedEvent }>(`/events/manage/${encodeURIComponent(slug)}`)).event;
  } catch (error) {
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) return null;
    throw error;
  }
});

/** What waits for this person and the money so far. Null when it cannot be read; the page still works without. */
export const getEventWork = cache(async (slug: string): Promise<EventWork | null> => {
  try {
    return await apiFetchServer<EventWork>(`/events/manage/${encodeURIComponent(slug)}/work`);
  } catch {
    return null;
  }
});

/** Who is looking at which event, and as what. Null while signed out or without access; the frame explains that. */
export async function getEventWorkspace(slug: string) {
  const [user, event] = await Promise.all([getCurrentUser(), getManagedEvent(slug)]);
  if (!user || !event) return null;
  const roles = getEventRolesForEvent(user, event.id);
  const has = (...allowed: AppRole[]) => roles.some((role) => allowed.includes(role));
  return {
    user,
    event,
    roles,
    isAdmin: isSystemAdmin(user),
    basePath: `/dashboard/events/${slug}`,
    /** Does this work in the event. */
    has,
    /** May look at it: the System Admin reads everything. */
    canSee: (...allowed: AppRole[]) => isSystemAdmin(user) || has(...allowed),
  };
}

export type EventWorkspace = NonNullable<Awaited<ReturnType<typeof getEventWorkspace>>>;
