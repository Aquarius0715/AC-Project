import { describe, expect, it } from "vitest";
import { contractMatch, coverageKpis, registerKpis, type CoverageRow, type CustomerRow, type Standing } from "@ac/web/lib/assets";

const STANDING: Standing = { plans: [], contracts: 1, contractUnits: 1, overdue: 0, overdueAmount: null, restriction: null };
const row = (alerts: number, standing: Standing | null, status: CustomerRow["status"] = "active"): CustomerRow => ({
  id: "c", version: 1, name: "C", billingName: "C", orgId: "o", orgVersion: 1, orgStatus: status, profile: "general", since: "2026-01-01",
  properties: 1, propertyNames: [], units: 1, operation: "—", running: 0, known: 0, marks: [], status, alerts, standing,
});

const cover = (days: number | null, status: CoverageRow["status"] = "under_warranty"): CoverageRow => ({
  days, status, unitId: "u", unit: "U", sub: "", customerId: "c", customer: "C", model: "M", ends: "—", endsDate: "", endsAt: null, contractIds: [], contracts: "RTO", statusText: "",
});

describe("contractMatch attention", () => {
  it("matches the customers the Needs attention tile counts", () => {
    expect(contractMatch("attention", row(1, null))).toBe(true);
    expect(contractMatch("attention", row(0, { ...STANDING, overdue: 1 }))).toBe(true);
    expect(contractMatch("attention", row(0, { ...STANDING, restriction: { id: "r", state: "applied", contractId: "k" } }))).toBe(true);
    expect(contractMatch("attention", row(0, STANDING))).toBe(false);
    expect(contractMatch("attention", row(2, null, "inactive"))).toBe(false);
  });
});

it("the Needs attention tile counts alerts, late payments and restrictions of active customers", () => {
  const restricted = { ...STANDING, restriction: { id: "r", state: "applied", contractId: "k" } };
  const kpis = registerKpis([row(1, null), row(0, { ...STANDING, overdue: 1 }), row(0, restricted), row(0, STANDING), row(0, null), row(5, null, "inactive")], []);
  expect([kpis.customers, kpis.inactive, kpis.attention]).toStrictEqual([5, 1, 3]);
});

it("the warranty tiles count the last day, 30 and 90 days as within, and an ended warranty not at all", () => {
  const kpis = coverageKpis([cover(1), cover(30), cover(31), cover(90), cover(91), cover(0), cover(-1), cover(null, "no_coverage"), cover(null, "contract")]);
  expect([kpis.total, kpis.underWarranty, kpis.within30, kpis.within90, kpis.noCoverage, kpis.contract]).toStrictEqual([9, 5, 2, 4, 1, 1]);
});
