import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, ShieldAlert } from "lucide-react";

import { ApiError } from "@/lib/api/shared";
import type { BadgeTone } from "@/types";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatePanel } from "@/components/ui/state-panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/** The top of a workspace page: what it is and what one does here. */
export function WorkspaceIntro({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="workspace-intro">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0">
          <h1 className="break-words text-3xl font-semibold leading-tight tracking-tight lg:text-4xl">{title}</h1>
          <div className="mt-3 max-w-3xl text-sm leading-7 text-muted-foreground">{children}</div>
        </div>
        {action}
      </div>
    </section>
  );
}

export function NotYourRole({ children }: { children: React.ReactNode }) {
  return <StatePanel isWholePage icon={ShieldAlert} tone="warning" title="Not part of your role" description={children} />;
}

export function LoadProblem({ what, error }: { what: string; error: unknown }) {
  // Anything but an answer of the backend is a fault of this page, so leave a trace of it.
  if (!(error instanceof ApiError)) console.error(error);
  return (
    <StatePanel
      isWholePage
      icon={AlertTriangle}
      tone="error"
      title={`${what} could not be loaded`}
      description={error instanceof ApiError ? error.message : "Please try again in a moment."}
    />
  );
}

export type RecordRow = {
  id: string;
  href: string;
  title: string;
  detail?: React.ReactNode;
  amount: React.ReactNode;
  status: { label: string; tone: BadgeTone };
};

/** A list on the left; the chosen line opens in #details-panel. */
export function RecordList({
  title,
  description,
  rows,
  selectedId,
  amountTitle = "Amount",
  statusTitle = "Status",
  empty,
}: {
  title: string;
  description?: string;
  rows: RecordRow[];
  selectedId?: string | undefined;
  amountTitle?: string;
  statusTitle?: string;
  empty: { icon: LucideIcon; title: string; description: string };
}) {
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle className="text-xl">{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="p-0">
        {rows.length === 0 ? (
          <div className="p-6">
            <StatePanel {...empty} />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>What</TableHead>
                <TableHead className="text-right">{amountTitle}</TableHead>
                <TableHead>{statusTitle}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id} className={row.id === selectedId ? "bg-primary/5" : undefined}>
                  <TableCell>
                    <Link href={`${row.href}#details-panel`} aria-current={row.id === selectedId ? "true" : undefined} className="focus-ring break-words rounded font-semibold hover:text-primary">
                      {row.title}
                    </Link>
                    {row.detail ? <div className="mt-1 text-xs leading-5 text-muted-foreground">{row.detail}</div> : null}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-mono font-semibold">{row.amount}</TableCell>
                  <TableCell>
                    <Badge variant={row.status.tone}>{row.status.label}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

/** List beside details on wide screens, below each other on small ones. */
export function ListAndDetails({ list, children }: { list: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid items-start gap-6 2xl:grid-cols-[minmax(0,1fr)_420px]">
      {list}
      <div id="details-panel" className="scroll-mt-6 space-y-6">
        {children}
      </div>
    </div>
  );
}
