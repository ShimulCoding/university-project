import Link from "next/link";
import { History } from "lucide-react";

import { isSystemAdmin } from "@/lib/access";
import { auditAreas, describeAction, describeContext } from "@/lib/audit";
import { getAuditLog, listAuditLogs, listInternalEventOptions } from "@/lib/api/internal";
import { queryPage } from "@/lib/api/list";
import { getCurrentUser } from "@/lib/api/student";
import { buildRelativeHref } from "@/lib/detail-query";
import { formatDateTime } from "@/lib/format";
import { FilterCard } from "@/components/internal/filter-card";
import { ListAndDetails, LoadProblem, WorkspaceIntro } from "@/components/internal/workspace-page";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { InfoItem } from "@/components/ui/info-item";
import { Input } from "@/components/ui/input";
import { ListPagination } from "@/components/ui/list-pagination";
import { Select } from "@/components/ui/select";
import { StatePanel } from "@/components/ui/state-panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Audit log" };
export const dynamic = "force-dynamic";

const basePath = "/dashboard/audit";
const one = (value: string | string[] | undefined) => (typeof value === "string" && value.trim() ? value.trim() : undefined);

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!isSystemAdmin(await getCurrentUser())) return null;
  const params = await searchParams;
  const search = one(params.search)?.slice(0, 120);
  const actorId = one(params.actorId);
  const chosenId = one(params.auditLogId);
  const area = auditAreas.find((option) => option.value && option.value === params.area)?.value;

  try {
    const events = await listInternalEventOptions();
    const eventId = events.find((event) => event.id === params.eventId)?.id;
    const logs = await listAuditLogs({ page: queryPage(params.page), search, area, eventId, actorId });
    const selected = logs.find((log) => log.id === chosenId) ?? (chosenId ? await getAuditLog(chosenId) : logs[0] ?? null);
    const details = describeContext(selected?.context ?? null);

    return (
      <div className="flex flex-col gap-6 pb-8">
        <WorkspaceIntro title="Audit log">
          <p>Who did what, and when. Nobody can change or delete these lines, not even a System Admin.</p>
          {actorId ? (
            <p className="mt-2">
              Only one person&apos;s actions are shown. <Link href={basePath} className="focus-ring rounded font-medium text-foreground underline underline-offset-4">Show everybody&apos;s</Link>
            </p>
          ) : null}
        </WorkspaceIntro>

        <FilterCard resetHref={basePath}>
          <Field label="Search">
            <Input key={search ?? ""} name="search" type="search" defaultValue={search ?? ""} maxLength={120} placeholder="A person's name or email, or part of the text" />
          </Field>
          <Field label="What kind">
            <Select key={area ?? "all"} name="area" defaultValue={area ?? ""} options={auditAreas} />
          </Field>
          <Field label="Event">
            <Select key={eventId ?? "all"} name="eventId" defaultValue={eventId ?? ""} options={[{ value: "", label: "All events" }, ...events.map((event) => ({ value: event.id, label: event.title }))]} />
          </Field>
          {actorId ? <input type="hidden" name="actorId" value={actorId} /> : null}
        </FilterCard>

        <ListAndDetails
          list={
            <Card className="overflow-hidden">
              <CardHeader>
                <CardTitle className="text-xl">What happened</CardTitle>
                <CardDescription>The newest comes first. {logs.pagination.totalItems} in all.</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {logs.length === 0 ? (
                  <div className="p-6"><StatePanel icon={History} title="Nothing found" description="Check the spelling, or press Reset to see everything." /></div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>What</TableHead>
                        <TableHead>Who</TableHead>
                        <TableHead>When</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {logs.map((log) => (
                        <TableRow key={log.id} className={log.id === selected?.id ? "bg-primary/5" : undefined}>
                          <TableCell>
                            <Link href={`${buildRelativeHref(basePath, params, { auditLogId: log.id })}#details-panel`} aria-current={log.id === selected?.id ? "true" : undefined} className="focus-ring rounded font-semibold hover:text-primary">
                              {describeAction(log.action)}
                            </Link>
                            {log.summary ? <div className="mt-1 break-words text-xs leading-5 text-muted-foreground">{log.summary}</div> : null}
                          </TableCell>
                          <TableCell>{log.actor?.fullName ?? "The system"}</TableCell>
                          <TableCell className="whitespace-nowrap text-xs">{formatDateTime(log.createdAt)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          }
        >
          {selected ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-2xl">{describeAction(selected.action)}</CardTitle>
                {selected.summary ? <CardDescription className="break-words">{selected.summary}</CardDescription> : null}
              </CardHeader>
              <CardContent className="space-y-5 pt-0">
                <div className="grid gap-3 sm:grid-cols-2">
                  <InfoItem label="Who">
                    {selected.actor?.fullName ?? "The system"}
                    {selected.actor ? <span className="block break-all text-xs font-normal text-muted-foreground">{selected.actor.email}</span> : null}
                  </InfoItem>
                  <InfoItem label="When">{formatDateTime(selected.createdAt)}</InfoItem>
                </div>
                {selected.actor ? (
                  <Link href={`${basePath}?actorId=${selected.actor.id}`} className="focus-ring inline-flex min-h-11 items-center rounded text-sm font-medium underline underline-offset-4">Everything this person did</Link>
                ) : null}
                {details.length > 0 ? (
                  <div>
                    <h3 className="text-sm font-semibold">Written down with it</h3>
                    <dl className="mt-2 divide-y divide-border border-y border-border">
                      {details.map(([label, value]) => (
                        <div key={label} className="grid gap-1 py-2 text-sm sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
                          <dt className="text-muted-foreground">{label}</dt>
                          <dd className="break-all">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ) : null}
                <details className="rounded-xl border border-border px-4 py-3 text-sm">
                  <summary className="focus-ring cursor-pointer rounded font-medium">Technical details</summary>
                  <dl className="mt-3 space-y-2 text-xs leading-5 text-muted-foreground">
                    {[
                      ["Action", selected.action],
                      ["Record", `${selected.entityType} ${selected.entityId ?? ""}`],
                      ["Request", [selected.method, selected.route].filter(Boolean).join(" ") || "Not recorded"],
                      ["Internet address", selected.ipAddress ?? "Not recorded"],
                      ["Browser", selected.userAgent ?? "Not recorded"],
                      ["Line number", selected.id],
                    ].map(([label, value]) => (
                      <div key={label}><dt className="font-medium text-foreground">{label}</dt><dd className="break-all">{value}</dd></div>
                    ))}
                  </dl>
                </details>
              </CardContent>
            </Card>
          ) : null}
        </ListAndDetails>
        <ListPagination pagination={logs.pagination} />
      </div>
    );
  } catch (error) {
    return <LoadProblem what="The audit log" error={error} />;
  }
}
