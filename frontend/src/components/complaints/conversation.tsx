import { ExternalLink } from "lucide-react";

import type { ComplaintRecord } from "@/types";
import { buildApiUrl } from "@/lib/api/shared";
import { formatDateTime, formatEnumLabel, formatFileSize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

function Entry({ name, date, body, fromReviewer }: { name: string; date: string; body: string; fromReviewer: boolean }) {
  return (
    <li className={cn("max-w-[52rem] rounded-2xl border p-4 sm:p-5", fromReviewer ? "border-primary/20 bg-primary/5 sm:ml-10" : "border-border/70 bg-panel-muted sm:mr-10")}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-sm font-semibold">{name}</span>
        <time className="text-xs text-muted-foreground" dateTime={date}>{formatDateTime(date)}</time>
      </div>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-7">{body}</p>
    </li>
  );
}

/** The complaint itself and everything both sides wrote, oldest first. */
export function ComplaintConversation({ complaint, reader }: { complaint: ComplaintRecord; reader: "student" | "reviewer" }) {
  const student = reader === "student" ? "You" : complaint.submittedBy?.fullName ?? "The student";
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Conversation</CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        <ol className="space-y-4">
          <Entry name={student} date={complaint.createdAt} body={complaint.description} fromReviewer={false} />
          {complaint.messages.map((message) => (
            <Entry
              key={message.id}
              name={message.authorRole
                ? reader === "reviewer" && message.author
                  ? `${message.author.fullName} (${formatEnumLabel(message.authorRole)})`
                  : formatEnumLabel(message.authorRole)
                : student}
              date={message.createdAt}
              body={message.body}
              fromReviewer={message.authorRole !== null}
            />
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

export function ComplaintEvidence({ complaint }: { complaint: ComplaintRecord }) {
  if (complaint.evidence.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Files</CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        <ul className="grid gap-3">
          {complaint.evidence.map((document) => (
            <li key={document.id}>
              <a
                href={buildApiUrl(document.viewPath)}
                target="_blank"
                rel="noreferrer"
                className="focus-ring flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border/70 bg-panel px-4 py-3 text-sm hover:border-primary/30"
              >
                <span className="min-w-0">
                  <span className="block break-all font-medium">{document.originalName}</span>
                  <span className="text-xs text-muted-foreground">{formatFileSize(document.sizeBytes)}, {formatDateTime(document.createdAt)}</span>
                </span>
                <ExternalLink className="h-4 w-4 shrink-0" aria-label="Opens in a new tab" />
              </a>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
