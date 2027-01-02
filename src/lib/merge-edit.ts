/**
 * Apply edited form values over the original entry. Fields the form left undefined keep their
 * original value, so an edit never silently erases data the form does not show.
 */
export function mergeEdit<T extends { id: string }>(original: T, edited: Partial<T>): T {
  const out = { ...original };
  for (const [key, value] of Object.entries(edited) as [keyof T, T[keyof T]][]) {
    if (value !== undefined) out[key] = value;
  }
  out.id = original.id;
  return out;
}
