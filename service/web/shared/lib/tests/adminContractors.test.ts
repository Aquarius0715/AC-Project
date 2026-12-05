import { describe, expect, it } from "vitest";
import {
  contractorRefusal, contractorRows, kpiTiles, nextMonthStart, pendingCertificates, profileErrors, profileFacts, rateAmount, rateCardErrors, rateCardView, technicianRows,
  type ApiCertificate, type ApiProfile, type ApiRateCard, type ApiTechnician,
} from "@ac/web/lib/adminContractors";
import { i18nOf } from "@ac/web/lib/i18n";

const DEMO_CONTRACTOR_A = "Demo Contractor A";
const TEXT_2026_09_01T00_00_00Z = "2026-09-01T00:00:00Z";
const DEMO_INDOOR = "demo_indoor";
const TEXT_2026_10_01T00_00_00Z = "2026-10-01T00:00:00Z";
const REPAIR_BASE = "repair_base";

const MS = i18nOf({ locale: "ms", timeZone: "Asia/Tokyo" });

const NOW = Date.parse("2026-09-14T01:00:00Z"); // Mon 09:00 KL
const kpis = { period: { from: "2026-06-16T01:00:00Z", to: "2026-09-14T01:00:00Z" }, offerAcceptance: 92, arrivalInWindow: 96.2, firstTimeAccepted: 84, averageRating: 4.6, ratingCount: 12, reworkRate: 8 };
const profile = (over: Partial<ApiProfile>): ApiProfile => {
  return {
    id: "p-a", version: 2, organizationId: "org-a", name: DEMO_CONTRACTOR_A, status: "active", registrationNo: "SSM 202301012345", serviceAreas: ["Kuala Lumpur", "Selangor"],
    contactEmail: "ops@contractor-a.example", insuranceValidUntil: "2027-01-31T00:00:00Z", delegation: { from: "2026-04-01T00:00:00Z", to: "2027-01-31T00:00:00Z" }, rateCardId: "rc-3",
    suspendedReason: null, kpis, createdAt: "2026-04-01T00:00:00Z", updatedAt: TEXT_2026_09_01T00_00_00Z, ...over,
  };
};
const tech = (over: Partial<ApiTechnician>): ApiTechnician => {
  return { id: "m-a", displayName: "tech-external-a", organizationId: "org-a", role: "technician", validUntil: null,
    qualifications: [{ code: DEMO_INDOOR, validFrom: TEXT_2026_09_01T00_00_00Z, validUntil: "2027-09-01T00:00:00Z", revokedAt: null }], ...over };
};
const cert = (over: Partial<ApiCertificate>): ApiCertificate => {
  return { id: "c1", version: 1, membershipId: "m-a", organizationId: "org-a", code: DEMO_INDOOR, name: "Indoor", number: "N-1",
    issuedAt: "2025-10-15T00:00:00Z", expiresAt: "2026-10-15T00:00:00Z", fileName: "cert.pdf", status: "expiring", renewalOf: null, createdAt: TEXT_2026_09_01T00_00_00Z, ...over };
};

const qual = (validUntil: string, revokedAt: string | null = null) => ({ code: DEMO_INDOOR, validFrom: "2025-01-01T00:00:00Z", validUntil, revokedAt });
const badge = (...qualifications: ApiTechnician["qualifications"]) => technicianRows([tech({ qualifications })], [], NOW)[0]?.badge;
const card = (version: number, effectiveFrom: string): ApiRateCard => ({ version, effectiveFrom, id: `rc-${String(version)}`, contractorOrgId: "org-a", currency: "MYR", lines: [] });
const upload = (id: string, createdAt: string) => cert({ id, createdAt, status: "pending_verification" });

describe("HQ contractor register", () => {
  it("lists every contractor organization, with or without a profile", () => {
    const rows = contractorRows([{ id: "org-b", name: "Demo Contractor B" }, { id: "org-a", name: DEMO_CONTRACTOR_A }], [profile({}), profile({ id: "p-c", organizationId: "org-c", name: "C", status: "suspended" })], [tech({}), tech({ id: "m-a2" })]);
    expect(rows).toStrictEqual([
      { id: "org-a", name: DEMO_CONTRACTOR_A, sub: "Kuala Lumpur, Selangor · 2 technicians", badge: { label: "Active", tone: "ok" } },
      { id: "org-b", name: "Demo Contractor B", sub: "no contractor profile yet · 0 technicians", badge: { label: "No profile", tone: "muted" } },
    ]);
    expect(contractorRows([{ id: "org-c", name: "C" }], [profile({ organizationId: "org-c", status: "suspended" })], [])[0]).toMatchObject({ sub: "Kuala Lumpur, Selangor · offers suspended", badge: { label: "Suspended", tone: "crit" } });
  });

  it("shows the KPI tiles and the profile facts", () => {
    expect(kpiTiles(kpis).map((t) => [t.label, t.value])).toStrictEqual([["Offer acceptance", "92 %"], ["Arrival in window", "96 %"], ["Report accepted first time", "84 %"], ["Customer rating", "4.6"], ["Rework rate", "8 %"]]);
    const empty = kpiTiles({ ...kpis, offerAcceptance: null, averageRating: null, ratingCount: 0, reworkRate: 12.5 });
    expect([empty[0]?.value, empty[0]?.sub, empty[3]?.value, empty[3]?.sub, empty[4]?.tone]).toStrictEqual(["—", "no answered offers · 90 d", "—", "0 ratings (Client)", "warn"]);
    expect(profileFacts(profile({}), NOW)).toStrictEqual([["Registration", "SSM 202301012345"], ["Service areas", "Kuala Lumpur, Selangor"], ["Delegation period", "1 Apr 2026 – 31 Jan 2027"], ["Contact", "ops@contractor-a.example"], ["Insurance", "valid to 31 Jan 2027"]]); // Kuala Lumpur days
    expect(profileFacts(profile({ insuranceValidUntil: "2026-08-01T00:00:00Z" }), NOW)[4]?.[1]).toBe("expired 1 Aug 2026");
    expect(profileFacts(profile({ insuranceValidUntil: null }), NOW)[4]?.[1]).toBe("not recorded — the delegation runs a year");
  });

  it("shows the rate card in effect and the scheduled ones", () => {
    const cards: ApiRateCard[] = [
      { id: "rc-4", version: 4, contractorOrgId: "org-a", effectiveFrom: TEXT_2026_10_01T00_00_00Z, currency: "MYR", lines: [{ workType: REPAIR_BASE, amountMinor: 47_000, note: null }] },
      { id: "rc-3", version: 3, contractorOrgId: "org-a", effectiveFrom: "2026-06-01T00:00:00Z", currency: "MYR", lines: [{ workType: "rework_deduction", amountMinor: 12_000, note: "2nd return" }, { workType: "periodic_inspection", amountMinor: 38_000, note: "per unit visit" }] },
    ];
    const v = rateCardView(cards, "rc-3", NOW);
    expect(v.current).toStrictEqual({ title: "Rate card v3 (from 1 Jun 2026)", since: "v3 (from 1 Jun 2026)", currency: "MYR", lines: [{ workType: "periodic_inspection", label: "Periodic inspection (per unit)", amount: "380.00", entry: "380.00", note: "per unit visit" }, { workType: "rework_deduction", label: "Rework deduction (2nd return)", amount: "− 120.00", entry: "120.00", note: "2nd return" }] });
    expect(v.scheduled.map((s) => s.title)).toStrictEqual(["v4 from 1 Oct 2026 · scheduled"]);
    expect(v.nextVersion).toBe(5);
    expect(rateCardView([], null, NOW)).toStrictEqual({ current: null, scheduled: [], nextVersion: 1 });
    expect(rateAmount({ workType: "emergency", amountMinor: 65_000 })).toBe("650.00");
    // R835: a line of 1,000 or more pre-fills the form without the thousands separator, so it saves again as it is.
    const big = rateCardView([{ id: "rc-5", version: 5, contractorOrgId: "org-a", effectiveFrom: "2026-06-01T00:00:00Z", currency: "MYR", lines: [{ workType: "emergency", amountMinor: 150_050, note: null }] }], "rc-5", NOW);
    expect(big.current?.lines.map((l) => [l.amount, l.entry])).toStrictEqual([["1,500.50", "1500.50"]]);
    expect(rateCardErrors({ effectiveFrom: TEXT_2026_10_01T00_00_00Z, lines: (big.current?.lines ?? []).map((l) => ({ workType: l.workType, amount: l.entry, note: "" })) }, NOW)).toStrictEqual({});
  });

  it("names each technician's certificate state", () => {
    const rows = technicianRows([
      tech({}), tech({ id: "m-a2", displayName: "tech-external-a2" }), tech({ id: "m-b", displayName: "tech-external-b", validUntil: TEXT_2026_09_01T00_00_00Z }),
      tech({ id: "m-c", displayName: "tech-c", qualifications: [{ code: DEMO_INDOOR, validFrom: "2026-01-01T00:00:00Z", validUntil: TEXT_2026_10_01T00_00_00Z, revokedAt: null }] }),
      tech({ id: "m-d", displayName: "tech-d" }),
    ], [cert({}), cert({ id: "c2", membershipId: "m-d", status: "pending_verification" })], NOW);
    expect(rows.map((r) => [r.name, r.sub, r.badge.label])).toStrictEqual([
      ["tech-external-a", "Indoor", "1 expiring · 15 Oct"], ["tech-external-a2", "Indoor", "Valid"],
      ["tech-c", "Indoor", "expiring · 1 Oct"], ["tech-d", "Indoor", "1 awaiting verification"], ["tech-external-b", "membership ended 1 Sept", "Expired"], // ended last
    ]);
    expect(pendingCertificates([cert({}), cert({ id: "c2", status: "pending_verification" })]).map((c) => c.id)).toStrictEqual(["c2"]);
  });

  it("takes the qualification that ends first, whatever their order, and says when none holds", () => {
    expect(badge(qual("2027-09-01T00:00:00Z"), qual(TEXT_2026_10_01T00_00_00Z))).toStrictEqual({ label: "expiring · 1 Oct", tone: "warn" });
    expect(badge(qual(TEXT_2026_09_01T00_00_00Z))).toStrictEqual({ label: "Expired", tone: "crit" });
    expect(badge(qual("2027-09-01T00:00:00Z", TEXT_2026_09_01T00_00_00Z))).toStrictEqual({ label: "None", tone: "muted" }); // revoked
    expect(badge(qual("2026-10-14T01:00:00Z"))?.tone).toBe("warn"); // 30 days to the minute
    expect(badge(qual("2026-10-14T01:01:00Z"))).toStrictEqual({ label: "Valid", tone: "ok" });
  });

  it("warns of no certificate that a verified renewal replaced, and names the qualifications in force", () => {
    const label = (...renewals: Partial<ApiCertificate>[]) =>
      technicianRows([tech({})], [cert({}), ...renewals.map((r, n) => cert({ id: `n${String(n)}`, expiresAt: "2027-10-15T00:00:00Z", status: "valid", ...r }))], NOW)[0]?.badge.label;
    const warning = "1 expiring · 15 Oct";
    expect([label({}), label({ code: "other", renewalOf: "c1" })]).toStrictEqual(["Valid", "Valid"]);
    // another qualification, another technician, an upload HQ refused, and an earlier certificate replace nothing
    expect([label({ code: "demo_outdoor" }), label({ membershipId: "m-x" }), label({ status: "rejected" }), label({ expiresAt: "2026-09-01T00:00:00Z", status: "expired" })]).toStrictEqual([warning, warning, warning, warning]);
    const lapsed = { ...qual(TEXT_2026_09_01T00_00_00Z), code: "demo_outdoor" };
    expect(technicianRows([tech({ qualifications: [qual("2027-09-01T00:00:00Z"), lapsed] })], [], NOW)[0]).toMatchObject({ sub: "Indoor", badge: { label: "Valid" } });
  });

  it("sorts the scheduled rate cards by their start and the uploads to verify by their age", () => {
    const view = rateCardView([card(6, "2026-12-01T00:00:00Z"), card(5, TEXT_2026_10_01T00_00_00Z), card(4, new Date(NOW).toISOString())], null, NOW);
    expect(view.scheduled.map((s) => s.id)).toStrictEqual(["rc-5", "rc-6"]); // the one that starts now is in effect
    expect(pendingCertificates([upload("new", "2026-09-12T00:00:00Z"), upload("old", "2026-09-02T00:00:00Z")]).map((c) => c.id)).toStrictEqual(["old", "new"]);
  });

  it("checks the profile and rate card forms", () => {
    expect(profileErrors({ registrationNo: "SSM 1", serviceAreas: "Penang, Kedah", contactEmail: "ops@b.example" })).toStrictEqual({});
    expect(profileErrors({ registrationNo: " ", serviceAreas: "Penang, penang", contactEmail: "nope" })).toStrictEqual({ registrationNo: "1–64 characters.", serviceAreas: "1–20 different areas, comma-separated.", contactEmail: "A valid e-mail address." });
    // 254 bytes, as the contractor profile save counts (len in Go)
    expect(profileErrors({ registrationNo: "SSM 1", serviceAreas: "Penang", contactEmail: `${"é".repeat(130)}@b.example` })).toStrictEqual({ contactEmail: "A valid e-mail address." });
    const lines = [{ workType: REPAIR_BASE, amount: "450", note: "" }];
    expect(rateCardErrors({ effectiveFrom: TEXT_2026_10_01T00_00_00Z, lines }, NOW)).toStrictEqual({});
    expect(rateCardErrors({ effectiveFrom: TEXT_2026_09_01T00_00_00Z, lines: [...lines, ...lines] }, NOW)).toStrictEqual({ effectiveFrom: "Effective from a future date.", lines: "Each work type once." });
    expect(rateCardErrors({ effectiveFrom: TEXT_2026_10_01T00_00_00Z, lines: [{ workType: "emergency", amount: "-1", note: "" }] }, NOW).lines).toMatch(/non-negative/);
    expect(nextMonthStart(NOW)).toBe("2026-09-30T16:00:00.000Z"); // 2026-10-01 00:00 KL
    expect(contractorRefusal({ code: "CONFLICT", messageKey: "errors.profile_exists", fieldErrors: {} })).toBe("Not saved: this organization already has a contractor profile.");
  });
});

describe("HQ contractor register in Malay (IR291)", () => {
  it("words the rows, tiles, facts, rate card and technicians; the dates stay Kuala Lumpur days", () => {
    expect(contractorRows([{ id: "org-b", name: "B" }], [], [], MS.t)[0]).toMatchObject({ sub: "belum ada profil kontraktor · 0 juruteknik", badge: { label: "Tiada profil" } });
    expect(kpiTiles(kpis, MS.t).map((k) => k.label)).toStrictEqual(["Penerimaan tawaran", "Ketibaan dalam tetingkap", "Laporan diterima kali pertama", "Penilaian pelanggan", "Kadar kerja semula"]);
    expect(profileFacts(profile({ insuranceValidUntil: "2027-01-30T16:00:00Z" }), NOW, MS)[4]).toStrictEqual(["Insurans", "sah hingga 31 Jan 2027"]); // 00:00 on the 31st in Kuala Lumpur, whatever the display zone
    const v = rateCardView([{ id: "rc-3", version: 3, contractorOrgId: "org-a", effectiveFrom: "2026-05-31T16:00:00Z", currency: "MYR", lines: [{ workType: REPAIR_BASE, amountMinor: 47_000, note: null }] }], "rc-3", NOW, MS);
    expect([v.current?.title, v.current?.lines[0]?.label]).toStrictEqual(["Kad kadar v3 (dari 1 Jun 2026)", "Pembaikan — lawatan asas"]);
    expect(technicianRows([tech({})], [cert({})], NOW, MS)[0]?.badge.label).toBe("1 hampir tamat · 15 Okt");
    expect(contractorRefusal({ code: "NOT_FOUND", messageKey: "error.notFound", fieldErrors: {} }, MS.t)).toBe("Kontraktor atau sijil tidak lagi wujud.");
    // IR643: a second rate card for the same start time is refused on the field, and the screen says so
    expect(contractorRefusal({ code: "VALIDATION", messageKey: "error.validation", fieldErrors: { effectiveFrom: "error.duplicate" } })).toBe("effectiveFrom: a rate card already starts then");
  });
});
