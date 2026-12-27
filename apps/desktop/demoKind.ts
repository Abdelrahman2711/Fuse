/** Keep the offline planner and the preview in sync. */
export function demoKind(idea: string) {
  if (/\b(weather|forecasts?|temperature)\b/i.test(idea)) return 'weather';
  if (/\b(tasks?|to[\s-]?dos?|checklists?)\b/i.test(idea)) return 'tasks';
  return 'other';
}
