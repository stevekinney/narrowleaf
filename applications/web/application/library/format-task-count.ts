/** The badge text and the screen-reader text for a task count. 1,000 is the cap, so it means 1,000 or more. */
export function formatTaskCount(total: number): {
  badge: string;
  description: string;
} {
  if (total >= 1000) {
    return { badge: "999+", description: "more than 999 tasks" };
  }
  if (total === 1) return { badge: "1", description: "1 task" };
  return { badge: String(total), description: `${String(total)} tasks` };
}
