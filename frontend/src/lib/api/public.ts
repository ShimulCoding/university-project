import { cache } from "react";

import { apiList } from "@/lib/api/list";
import type { PublicEvent, PublicFinancialSummary } from "@/types";

import { apiFetchServer } from "@/lib/api/server";
import { ApiError } from "@/lib/api/shared";

export async function listPublicEvents(query?: { page?: string;
  status?: string;
  search?: string;
}) {
  return apiList<PublicEvent>("/events", "events", query);
}

/** Asked once per page: the page itself and its title both need it. */
export const getPublicEvent = cache(async (eventLookup: string) => {
  const response = await apiFetchServer<{ event: PublicEvent }>(`/events/${encodeURIComponent(eventLookup)}`);
  return response.event;
});

export async function listPublicFinancialSummaries(query?: { page?: string; search?: string }) {
  return apiList<PublicFinancialSummary>("/public/financial-summaries", "summaries", { ...query, latestOnly: "true" });
}

/** Asked once per page: the page itself and its title both need it. */
export const getPublicFinancialSummary = cache(async (eventLookup: string) => {
  const response = await apiFetchServer<{ summary: PublicFinancialSummary }>(`/public/financial-summaries/${encodeURIComponent(eventLookup)}`);
  return response.summary;
});

/** Null when the event has no published summary, or when it cannot be read just now. */
export async function getPublicSummaryOrNull(eventLookup: string) {
  try {
    return await getPublicFinancialSummary(eventLookup);
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}
