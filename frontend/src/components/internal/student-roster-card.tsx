"use client";

import { useState } from "react";

import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { postJson } from "@/lib/api/client";
import type { StudentRosterSummary } from "@/types";

const maxFileBytes = 1_800_000;

export function StudentRosterCard({ roster }: { roster: StudentRosterSummary }) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState("replace");
  const [confirmingStop, setConfirmingStop] = useState(false);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const { feedback, isPending, runAction } = useActionState();
  const inUse = roster.entries > 0;

  const readFile = async (file: File | undefined) => {
    setFileProblem(null);
    if (!file) return;
    if (file.size > maxFileBytes || /\.xlsx?$/i.test(file.name)) {
      setFileProblem("Choose a CSV or text file. In Excel, use Save As and pick CSV, or copy the two columns and paste them below.");
      return;
    }
    setText(await file.text());
  };

  return (
    <Card id="student-list">
      <CardHeader>
        <CardTitle>Student list for sign-up</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <p className="text-sm leading-6 text-muted-foreground" role="status">
          {inUse
            ? `Sign-up is checked against ${roster.entries} ${roster.entries === 1 ? "student" : "students"}.${roster.withoutEmail > 0 ? ` No email on the list for ${roster.withoutEmail} of them, so anyone who knows that Student ID can use it.` : ""}`
            : "No list is in use. Anyone can sign up with any Student ID, and the first person to use an ID keeps it."}
        </p>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void runAction(async () => {
              await postJson("/student-roster/import", { text, mode });
              setText("");
            }, "The student list was updated.");
          }}
        >
          <Field label="List file" description="A CSV or text file with one student per line." error={fileProblem}>
            <Input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(event) => void readFile(event.target.files?.[0])} />
          </Field>
          <Field
            label="Or paste the list"
            description="Student ID first, then the email the department has for that student. Copying two columns from a spreadsheet works."
          >
            <Textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={"231-115-001, student@example.edu\n231-115-002, another@example.edu"}
              rows={6}
              spellCheck={false}
              required
            />
          </Field>
          <Field label="What to do with it">
            <Select
              value={mode}
              onChange={(event) => setMode(event.target.value)}
              options={[
                { value: "replace", label: "Use this as the complete list" },
                { value: "add", label: "Add these students to the current list" },
              ]}
            />
          </Field>
          <Button type="submit" disabled={isPending || !text.trim()}>
            Import student list
          </Button>
        </form>
        {inUse ? (
          <div className="space-y-3 border-t border-border pt-4">
            <p className="text-sm leading-6 text-muted-foreground">
              Existing accounts are not affected by changes here.
            </p>
            {confirmingStop ? (
              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isPending}
                  onClick={() => void runAction(async () => { await postJson("/student-roster/clear", {}); setConfirmingStop(false); }, "Sign-up is open to every Student ID again.")}
                >
                  Yes, open sign-up to every Student ID
                </Button>
                <Button type="button" variant="outline" disabled={isPending} onClick={() => setConfirmingStop(false)}>
                  Keep checking
                </Button>
              </div>
            ) : (
              <Button type="button" variant="outline" disabled={isPending} onClick={() => setConfirmingStop(true)}>
                Stop using the list
              </Button>
            )}
          </div>
        ) : null}
        <FeedbackMessage feedback={feedback} />
      </CardContent>
    </Card>
  );
}
