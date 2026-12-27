import { cache } from "react";

import { apiList, apiOptions } from "@/lib/api/list";
import type { Pagination } from "@/lib/api/list";
import type { ComplaintListItem, ComplaintRecord, RegistrationRecord, RemovedRegistration, UserProfile } from "@/types";

import { ApiError } from "@/lib/api/shared";
import { apiFetchServer } from "@/lib/api/server";

/** Asked once per page, however many parts of the page need it. */
export const getCurrentUser = cache(async () => {
  try {
    const response = await apiFetchServer<{ user: UserProfile }>("/auth/me");
    return response.user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return null;
    }

    throw error;
  }
});

export async function getRegistration(registrationId: string) {
  const response = await apiFetchServer<{ registration: RegistrationRecord }>(
    `/registrations/${registrationId}`,
  );

  return response.registration;
}

export type EventCardContext = { isSignedIn: boolean; registrationByEventId: Record<string, string> };

/** What an event card needs to know about the visitor: signed in or not, and which events they already joined. */
export async function getEventCardContext(): Promise<EventCardContext> {
  const user = await getCurrentUser();
  if (!user) return { isSignedIn: false, registrationByEventId: {} };
  const registrations = user.studentId ? await apiOptions<RegistrationRecord>("/registrations/me", "registrations") : [];
  return { isSignedIn: true, registrationByEventId: Object.fromEntries(registrations.map((registration) => [registration.event.id, registration.id])) };
}

export async function listMyRegistrations(page?: string, eventId?: string) {
  return apiList<RegistrationRecord>("/registrations/me", "registrations", { page, eventId });
}

/** Also the registrations an event team removed, with the reason. */
export async function getMyRegistrations(page?: string) {
  return apiFetchServer<{ registrations: RegistrationRecord[]; removed: RemovedRegistration[]; pagination: Pagination }>("/registrations/me", { query: { page } });
}

export async function listMyComplaints(page?: string) {
  return apiList<ComplaintListItem>("/complaints/mine", "complaints", { page });
}

export async function getComplaint(complaintId: string) {
  return (await apiFetchServer<{ complaint: ComplaintRecord }>(`/complaints/${complaintId}`)).complaint;
}
