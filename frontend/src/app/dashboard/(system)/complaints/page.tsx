import { isSystemAdmin } from "@/lib/access";
import { listInternalEventOptions } from "@/lib/api/internal";
import { getCurrentUser } from "@/lib/api/student";
import { ComplaintDesk } from "@/components/internal/complaint-desk";

export const metadata = { title: "Complaints" };
export const dynamic = "force-dynamic";

export default async function PlatformComplaintsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [query, user] = await Promise.all([searchParams, getCurrentUser()]);
  if (!user || !isSystemAdmin(user)) return null;
  return <ComplaintDesk user={user} basePath="/dashboard/complaints" query={query} events={await listInternalEventOptions()} />;
}
