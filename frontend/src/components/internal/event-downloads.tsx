"use client";

import { useState } from "react";
import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { fetchFile } from "@/lib/api/client";
import { getApiErrorMessage } from "@/lib/api/shared";
import { downloadBlob } from "@/lib/download";

type EventDownload = { label: string; path: string; fileName: string };

export function EventDownloads({ downloads }: { downloads: EventDownload[] }) {
  const [active, setActive] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const download = async (file: EventDownload) => {
    setActive(file.path);
    setError(null);
    try {
      downloadBlob(await fetchFile(file.path), file.fileName);
    } catch (reason) {
      setError(getApiErrorMessage(reason, "The file could not be downloaded."));
    } finally {
      setActive(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Download for Excel</CardTitle>
        <CardDescription>
          These files hold students’ personal details. Keep them private and delete them when you are done. Every download is recorded.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-3">
          {downloads.map((file) => (
            <Button key={file.path} type="button" variant="outline" disabled={active !== null} onClick={() => void download(file)}>
              <Download className="h-4 w-4" aria-hidden="true" />
              {active === file.path ? "Preparing file" : file.label}
            </Button>
          ))}
        </div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </CardContent>
    </Card>
  );
}
