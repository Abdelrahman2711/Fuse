/** Checks text that comes from the page. */
export function requireText(value: unknown, label: string, maxLength: number): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new Error(`${label} cannot be empty.`);
  if (text.length > maxLength) throw new Error(`${label} cannot be longer than ${maxLength} characters.`);
  return text;
}
