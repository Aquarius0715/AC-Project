// fault: what people see while a part of the stack is stopped and started again (deploy/load/fault.sh, IR979). Errors are
// expected, answers that never come are not: every call has to end within 35 seconds. The customers ask for maintenance
// all along, and each request the API confirmed is written to the log, so that fault.sh can look for it afterwards.
import { sleep } from "k6";
import exec from "k6/execution";
import { call } from "../lib/api.ts";
import { env } from "../lib/env.ts";
import { loadUsers } from "../lib/manifest.ts";

const customers = loadUsers(env.manifest).filter((u) => u.group === "customer" && u.unitIds.length > 0);

export const options = {
  scenarios: { fault: { executor: "constant-vus", vus: 8, duration: "75s", gracefulStop: "40s" } },
  thresholds: { http_req_duration: ["max<35000"] },
};

const DAY_MS = 86_400_000;
const slot = (days: number): { startAt: string; endAt: string } => {
  const start = Date.now() + days * DAY_MS;
  return { startAt: new Date(start).toISOString(), endAt: new Date(start + 7_200_000).toISOString() };
};

export default function fault(): void {
  const user = customers[(exec.vu.idInTest - 1) % customers.length];
  const unitId = user?.unitIds[exec.vu.iterationInScenario % user.unitIds.length];
  if (!user || !unitId) throw new Error("the manifest has no customer with a unit");
  call(user, { method: "GET", name: "units.list", path: "/v1/units?limit=20" });
  const [first, second, third] = [slot(2), slot(3), slot(4)];
  const { data } = call(user, {
    body: {
      alternativeSlots: [second, third],
      requestedEnd: first.endAt,
      requestedStart: first.startAt,
      symptom: "Fault test: the filter needs a check",
      type: "reactive",
      unitId,
    },
    method: "POST",
    name: "jobs.create",
    path: "/v1/jobs",
  });
  if (typeof data === "object" && data !== null && "id" in data && typeof data.id === "string") console.error(`confirmed job ${data.id}`);
  sleep(2);
}

export { fixedSummary as handleSummary } from "../lib/run.ts";
