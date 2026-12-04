// years: the calls that read the history, one at a time, on a database with three years of use (deploy/load/years.sql,
// IR995). Every call is made 10 times, and its slowest time is in the report; no error is allowed.
import { env } from "../lib/env.ts";
import { loadUsers, type User } from "../lib/manifest.ts";
import { historyCalls, readHistory } from "../lib/years.ts";
import { slowest } from "../lib/summary.ts";

const users = loadUsers(env.manifest);
/** The first account of each kind: the power readings are those of the first customers. */
const people = ["customer", "partner", "technician", "hq"].flatMap((group): User[] => {
  const found = users.find((u) => u.group === group);
  return found ? [found] : [];
});
const names = historyCalls(people);

export const options = {
  scenarios: { years: { executor: "per-vu-iterations", vus: 1, iterations: 10, maxDuration: "30m" } },
  thresholds: {
    ac_errors: ["rate==0"],
    ...Object.fromEntries(names.map((name) => [`ac_read_duration{name:${name}}`, ["p(95)<1000"]])),
  },
};

export default function years(): void {
  for (const user of people) readHistory(user);
}

export function handleSummary(data: unknown): Record<string, string> {
  return { stdout: slowest(data, names), "/out/summary.json": JSON.stringify(data, null, 2) };
}
