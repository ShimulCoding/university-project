/** The server refuses larger or other files; saying so before the upload saves a long wait. */
export const evidenceAccept = "image/jpeg,image/png,application/pdf";
export const evidenceLimitMb = 8;

export function checkEvidence(files: File[], maxFiles: number): string | null {
  if (files.length > maxFiles) return `Choose ${maxFiles} files at most.`;
  const large = files.find((file) => file.size > evidenceLimitMb * 1024 * 1024);
  if (large) return `"${large.name}" is larger than ${evidenceLimitMb} MB. Choose a smaller file.`;
  const other = files.find((file) => !evidenceAccept.split(",").includes(file.type));
  return other ? `"${other.name}" is not a JPG, PNG or PDF file.` : null;
}
