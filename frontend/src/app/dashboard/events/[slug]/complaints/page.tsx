import { getEventRolesForEvent } from "@/lib/access";
import { apiFetchServer } from "@/lib/api/server";
import { getCurrentUser } from "@/lib/api/student";
import type { ManagedEvent } from "@/types";
import { ComplaintDesk } from "@/components/internal/complaint-desk";

export const metadata = { title: "Complaints" };
export const dynamic = "force-dynamic";

export default async function EventComplaintsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug }, query, user] = await Promise.all([params, searchParams, getCurrentUser()]);
  if (!user) return null;
  const { event } = await apiFetchServer<{ event: ManagedEvent }>(`/events/manage/${slug}`);
  if (getEventRolesForEvent(user, event.id).length === 0) return null;
  return <ComplaintDesk user={user} basePath={`/dashboard/events/${slug}/complaints`} query={query} event={event} />;
}
