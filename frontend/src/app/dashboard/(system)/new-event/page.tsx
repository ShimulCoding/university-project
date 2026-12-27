import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { isSystemAdmin } from "@/lib/access";
import { getCurrentUser } from "@/lib/api/student";
import { EventCreateForm } from "@/components/internal/events-actions";

export const metadata = { title: "Create event" };
export const dynamic = "force-dynamic";

export default async function NewEventPage() {
  if (!isSystemAdmin(await getCurrentUser())) return null;

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      <Link href="/dashboard/events" className="focus-ring flex w-fit items-center gap-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-success">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Events and teams
      </Link>
      <h1 className="text-3xl font-semibold tracking-tight lg:text-4xl">Create a new event</h1>
      <EventCreateForm />
    </div>
  );
}
