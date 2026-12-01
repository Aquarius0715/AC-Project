// Customer alerts (DATA_SOURCE=API): the alert titles every role shows and the customer's alert inbox rows (IR51:
// unresolved critical / warning alerts need attention, the rest are information; DD-C08 read state on the
// notifications). Pure code shared by server and client.
import { EN, showTime, translator, type I18n, type T } from "@ac/web/lib/i18n";
import { evidenceText, resolutionText } from "@ac/web/lib/evidence";
import type { IconName } from "@ac/web/components/Icon";
import { lookup } from "@ac/web/lib/lookup";
export interface Alert { id: string; title: string; sev: "warning" | "normal"; kind: string; kindIcon: IconName; icon: IconName; where: string; ev: string; group: "attn" | "info"; read: boolean }

/** Alert of service-contracts.ts (fields shown on this screen). */
export interface ApiAlert {
  id: string; unitId: string; type: string; severity: "critical" | "warning" | "normal"; status: string; causeCode: string; evidenceKind: string; evidenceText: string; detectedAt: string;
  acknowledgedAt?: string | null; resolvedAt?: string | null; resolutionReason?: string | null;
  /** The condition that raised it (AlertRule, IR284): a default rule's fixed name, or the customer's own policy's. */
  rule?: { name: string } | null;
}

const causeTitle: Record<string, string> = { window_open: "Possible open window", insulation_loss: "Poor insulation suspected" };
const typeTitle: Record<string, string> = { maintenance: "Filter cleaning reminder", quality: "Air quality alert", tamper: "Device tamper", reconciliation_required: "Restriction check needed", restriction_bypass: "Restriction may be bypassed", sensor: "Sensor alert" };
const evidenceLabel: Record<string, string> = { inferred: "Evidence (inferred)", inspection: "Inspection record", demo_observation: "Evidence (demo observation)" };
/** The kind of an alert (Figma Client 06a, DD-C08): an inspection record; a load cause — an open window or poor
insulation — that is only suspected, never a fault (BIZ-17, IR315); a maintenance reminder; an air-quality alert;
else a fault. */
type AlertKind = "inspection" | "load" | "maintenance" | "quality" | "fault";
const kindOf = (a: Pick<ApiAlert, "type" | "causeCode" | "evidenceKind">): AlertKind => {
  if (a.evidenceKind === "inspection") return "inspection";
  if (a.causeCode === "window_open" || a.causeCode === "insulation_loss") return "load";
  if (a.type === "maintenance") return "maintenance";
  if (a.type === "quality") return "quality";
  return "fault";
};
const kindLabel: Record<AlertKind, string> = { inspection: "Inspection record", load: "Load cause (possible)", maintenance: "Maintenance reminder", quality: "Air quality", fault: "Fault" };
const kindIcon: Record<AlertKind, IconName> = { inspection: "edit", load: "home", maintenance: "time", quality: "airQuality", fault: "error" };

// what to do next, by suspected cause, then by type, then by kind (IR800): every unresolved alert names a next step
const causeNext: Record<string, string> = {
  window_open: "Check that the room's windows and doors are closed. If nobody is in the room, turn the AC off.",
  insulation_loss: "The AC works but needs more power. Ask for an inspection when it suits you.",
};
const typeNext: Record<string, string> = {
  tamper: "Check whether someone opened the AC's cover. If nobody should have, request a repair.",
  reconciliation_required: "HQ is checking this AC's restriction. Nothing to do; remote control may pause meanwhile.",
  restriction_bypass: "The AC's restriction device stopped working while a restriction is on. Reconnect it and keep it in sight of the AC; HQ checks the unit.",
};
const kindNext: Record<AlertKind, string> = {
  inspection: "A technician's note. Nothing to do unless the problem comes back.",
  load: "Check the room for what makes the AC work harder.",
  maintenance: "Book a filter cleaning. The AC keeps working, but cools less well until then.",
  quality: "Air the room or switch on ventilation, then check Air quality for the latest readings.",
  fault: "Request a repair. A technician checks the AC.",
};
/** The next step of an unresolved alert; null once it is resolved (IR800). */
export function alertNext(a: Pick<ApiAlert, "causeCode" | "type" | "evidenceKind" | "status">, t: T = translator("en")): string | null {
  return a.status === "resolved" ? null : t(lookup(causeNext, a.causeCode) ?? lookup(typeNext, a.type) ?? kindNext[kindOf(a)]);
}

/** The six default rules' fixed names (IR120) in the display language; a customer's own policy keeps the name it was
given. */
const defaultRuleTitle = (name: string, t: T): string | undefined => lookup({
  Ventilation: t("Ventilation"), "Dust / filter": t("Dust / filter"), "Refrigerant low pressure": t("Refrigerant low pressure"),
  "Compressor short-cycling": t("Compressor short-cycling"), "Clogged filter": t("Clogged filter"), "AC offline": t("AC offline"),
}, name);

/** The display title of an alert: its suspected cause, else, for a sensor alert, the rule that raised it ("AC offline"
rather than "Sensor alert", as the technician app showed already, IR905), else its type — in the display language
(IR260). */
export function alertTitle(a: Pick<ApiAlert, "causeCode" | "type" | "rule">, t: T = translator("en")): string {
  const cause = lookup(causeTitle, a.causeCode);
  if (cause) return t(cause);
  const rule = a.type === "sensor" ? a.rule?.name.trim() : undefined;
  return rule ? defaultRuleTitle(rule, t) ?? rule : t(lookup(typeTitle, a.type) ?? "Alert");
}

// ---- the customer alert inbox (DD-C08, IR242) ----

/** A notification about an alert (Notification of service-contracts.ts: the fields the inbox needs). */
export interface AlertNote { id: string; version: number; sourceAlertId: string | null; readAt: string | null }
export interface InboxAlert {
  id: string; unitId: string; type: string; title: string; severity: "critical" | "warning" | "normal";
  /** cause is the kind code; kind is its badge in the display language */
  cause: AlertKind; kind: string; kindIcon: IconName; where: string; evidence: string; group: "attn" | "info";
  /** state is the alert's status (open / acknowledged / resolved); text and detail are in the display language */
  status: { state: "open" | "acknowledged" | "resolved"; text: string; tone: "warn" | "primary" | "ok" | "muted"; detail: string };
  /** the signed-in membership's notifications about the alert: unread ones (marked read on opening) and how many exist */
  unread: { id: string; version: number }[]; notes: number;
  /** what the customer can do about it, in the display language; null once resolved (IR800) */
  next: string | null;
}
const rank = { critical: 0, warning: 1, normal: 2 };
/** One row per alert: the unit and its place, the status with its time and resolution, Needs attention for unresolved
critical / warning alerts (IR51), and the read state that lives on the notifications, never on the alert (DD-C08).
Texts in the display language, times IR44 in the user's display time zone (IR261). */
export function inboxAlerts(alerts: ApiAlert[], notes: AlertNote[], unit: (id: string) => { name: string; place: string } | undefined, i: I18n = EN): InboxAlert[] {
  const { t, display } = i;
  const stamp = (iso: string) => showTime(iso, display);
  const attn = (a: ApiAlert) => a.status !== "resolved" && a.severity !== "normal";
  // resolved with when and why, acknowledged but unresolved, or open
  const statusOf = (a: ApiAlert): InboxAlert["status"] => {
    if (a.status === "resolved") return { state: "resolved", text: t("Resolved"), tone: "ok", detail: [a.resolvedAt ? t("Resolved {when}", { when: stamp(a.resolvedAt) }) : t("Resolved"), a.resolutionReason && resolutionText(a.resolutionReason, t)].filter(Boolean).join(" · ") };
    if (a.status === "acknowledged") return { state: "acknowledged", text: t("Acknowledged"), tone: "primary", detail: a.acknowledgedAt ? t("Acknowledged {when} · still unresolved", { when: stamp(a.acknowledgedAt) }) : t("Acknowledged · still unresolved") };
    return { state: "open", text: t("Unresolved"), tone: a.severity === "normal" ? "muted" : "warn", detail: t("Open — not resolved yet") };
  };
  const order = [...alerts].toSorted((x, y) => Number(attn(y)) - Number(attn(x)) || rank[x.severity] - rank[y.severity] || y.detectedAt.localeCompare(x.detectedAt));
  return order.map((a): InboxAlert => {
    const u = unit(a.unitId);
    const mine = notes.filter((n) => n.sourceAlertId === a.id);
    const status = statusOf(a);
    return {
      id: a.id,
      unitId: a.unitId,
      type: a.type,
      title: alertTitle(a, t),
      severity: a.severity,
      cause: kindOf(a),
      kind: t(kindLabel[kindOf(a)]),
      kindIcon: kindIcon[kindOf(a)],
      where: t("{where} · detected {when}", { where: u ? [u.name, u.place].filter(Boolean).join(" · ") : "AC", when: stamp(a.detectedAt) }),
      evidence: `${t(lookup(evidenceLabel, a.evidenceKind) ?? "Evidence")}: ${evidenceText(a.evidenceText, t)}`,
      group: attn(a) ? "attn" : "info",
      unread: mine.filter((n) => n.readAt === null).map((n) => ({ id: n.id, version: n.version })),
      notes: mine.length,
      next: alertNext(a, t),
      status,
    };
  });
}
