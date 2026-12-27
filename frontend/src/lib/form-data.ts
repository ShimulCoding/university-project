/** The form's values, without file inputs that were left empty. */
export function readForm(form: HTMLFormElement) {
  const data = new FormData(form);
  for (const name of new Set(data.keys())) {
    const files = data.getAll(name);
    if (!files.some((value) => value instanceof File)) continue;
    data.delete(name);
    for (const file of files) if (file instanceof File && file.size > 0) data.append(name, file);
  }
  return data;
}

/** Which of a form's buttons was pressed. */
export const pressedButton = (event: React.FormEvent<HTMLFormElement>) =>
  (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
