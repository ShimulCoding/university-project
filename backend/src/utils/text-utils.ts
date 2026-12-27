export function sanitizeOptionalText(value: string | undefined): string | undefined {
  const trimmedValue = value?.trim();
  return trimmedValue ? trimmedValue : undefined;
}

/** A search for typed text: letters in any case, and % and _ are ordinary signs, not wildcards. */
export function containsText(text: string) {
  return { contains: text.trim().replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
}

export function sanitizeNullableText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  const trimmedValue = value.trim();
  return trimmedValue.length > 0 ? trimmedValue : null;
}
