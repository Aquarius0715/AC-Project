// /admin/devices (FR-A04, FR-A20, SCR-A04): in API mode a Server Component reads the capability register, units and
// devices; on the devices tab the selected device (devices.get) with its operations, calibrations and events; on the
// firmware tab the campaigns and the selected one (firmwareCampaigns.get). URL keys follow the screen catalog (tab,
// deviceId, campaignId). Writes are Server Actions (actions.ts). The Phase 1A demo keeps the fixture register. Texts and
// times of the first render are formatted here in the user's language and display time zone (IR295).
import { connection } from "next/server";
import { apiMode, coreAll, coreDisplay, coreNow, coreOp, corePermissions, orWhenForbidden, orAbsent, coreAllPage } from "@ac/web/lib/dal";
import { i18nOf } from "@ac/web/lib/i18n";
import {
  campaignRows, deviceRows, iotModelRows, modelRows,
  type ApiCalibration, type ApiCampaign, type ApiCapability, type ApiDevice, type ApiIoTModel, type ApiDeviceDetail, type ApiDeviceOperation, type ApiUnitLite,
} from "@ac/web/lib/devices";
import {
  calibrationText, deviceTiles, eventRows, firmwareCard, newerFirmware, newerVersions, openFaults, operationRows, sensorRows, techDeviceRows,
  type ApiAlertLite, type ApiDeviceEventFull,
} from "@ac/web/lib/techDevices";
import type { ApiCustomerRow } from "@ac/web/lib/assets";
import { withAccess } from "@ac/web/lib/withAccess";
import { DevicesDemo } from "./_components/devices-demo";
import { DevicesView, type DevicesLive } from "./_components/devices-view";
import { registryPage } from "./_lib/registry";
import { deviceModels, devicePlace, iotModelLabel, type PlacedUnit } from "./_lib/placement";
import { queryReader } from "@ac/web/lib/searchParams";

// members the session may not read (no identity.read)
const optional = orWhenForbidden;
// an alert or unit HQ cannot read (archived, another tenant) reads as absent
const absent = orAbsent;

// a role without the page's read permission sees which one it needs, not a failure (IR582)
export default async function AdminDevicesPage(props: PageProps<"/admin/devices">) {
  return withAccess("Devices & models", ["device.read"], () => AdminDevicesPageContent(props));
}

async function AdminDevicesPageContent({ searchParams }: Readonly<PageProps<"/admin/devices">>) {
  interface Page<T> { items: T[]; total: number }
  await connection();
  if (!apiMode()) return <DevicesDemo />;
  const sp = await searchParams;
  const one = queryReader(sp);
  const asked = one("tab");
  const tab = asked === "devices" || asked === "firmware" || asked === "iot" ? asked : "models";
  // the devices tab pages the registry on the server; the models and firmware tabs count every device of each model and
  // version and offer them to a campaign, so they read them all (IR723)
  // the Firmware campaigns tab shows its count from every tab, like the others; that tab reads the list itself (UI/UX loop R103)
  const [now, perms, display, caps, iot, units, registry, all, campaignTotal] = await Promise.all([
    coreNow(), corePermissions(), coreDisplay(),
    coreAllPage<ApiCapability>("capabilities.list"),
    coreAllPage<ApiIoTModel>("iotModels.list"),
    coreAllPage<ApiUnitLite>("units.list"),
    tab === "devices" ? registryPage(one("q")?.trim() ?? "", one("cursor") ?? null, one("deviceId") ?? null) : null,
    tab === "devices" ? Promise.resolve([] as ApiDevice[]) : coreAll<ApiDevice>("devices.list", {}, 10_000),
    tab === "firmware" ? Promise.resolve(null) : optional(coreOp<Page<ApiCampaign>>("firmwareCampaigns.list", { limit: 1 }).then((r) => r.total), null),
  ]);
  const devices = { items: registry?.items ?? all };
  const i = i18nOf(display);
  const rows = deviceRows(devices.items, units.items, i.t);
  const live: DevicesLive = {
    tab, now: now.toISOString(), canAudit: perms.has("audit.read"), canWrite: perms.has("device.write"),
    deviceTotal: registry?.total ?? all.length, campaignTotal, chosenModel: one(tab === "iot" ? "iotModelId" : "modelId") ?? null,
    ...(registry && { page: { q: one("q")?.trim() ?? "", next: registry.next, cursor: one("cursor") ?? null } }),
    models: modelRows(caps.items, units.items, devices.items, i), iotModels: iotModelRows(iot.items, units.items, devices.items, i), devices: rows,
    units: units.items.filter((u) => !u.archived).map((u) => ({ id: u.id, label: u.displayName, modelId: u.modelId, iotModelId: u.iotModelId ?? null })),
  };
  if (tab === "devices") {
    // the list and the detail as Figma Admin 246:2 and the technician's device screen draw them: sorted by serial, the
    // state chips, tiles, the bound unit, the actions, sensors with Calibrate…, the operation and calibration
    // history and the events (IR319)
    const names = new Map(units.items.map((u) => [u.id, u.displayName]));
    // each row says its IoT model (IR1057)
    const byId = new Map(devices.items.map((d) => [d.id, d]));
    live.rows = techDeviceRows(devices.items, names, now.getTime(), i.t).map((r) => ({ ...r, iotModel: iotModelLabel(iot.items, byId.get(r.id)?.iotModelId, byId.get(r.id)?.iotModelVersion) }));
    const row = live.rows.find((r) => r.id === one("deviceId")) ?? live.rows.at(0);
    if (row) {
      const { id } = row;
      type Operation = ApiDeviceOperation & { startedAt?: string | null; expiresAt?: string };
      const q = { limit: 20 };
      const [d, ops, cals, events] = await Promise.all([
        coreOp<ApiDeviceDetail & { activeOperation: Operation | null }>("devices.get", { id }),
        coreOp<Page<Operation>>("devices.operations", { deviceId: id, query: { ...q, sort: { field: "createdAt", direction: "desc" } } }),
        coreOp<Page<ApiCalibration>>("devices.calibrations", { deviceId: id, query: { ...q, sort: { field: "createdAt", direction: "desc" } } }),
        coreOp<Page<ApiDeviceEventFull>>("devices.events", { id, query: { limit: 50 } }),
      ]);
      // the unit it is on, or the one it is planned for, with its customer (IR1057)
      const unitId = d.unitId ?? d.targetUnitId ?? null;
      const [unit, alerts, customers] = await Promise.all([
        unitId ? absent(coreOp<PlacedUnit>("units.get", { id: unitId })) : null,
        Promise.all([...new Set(events.items.flatMap((e) => e.alertIds))].map((a) => absent(coreOp<ApiAlertLite>("alerts.get", { id: a })))),
        unitId ? optional(Promise.all((["active", "inactive"] as const).map((status) => coreAll<ApiCustomerRow>("customers.list", { filters: { status } }))).then((x) => x.flat()), null) : null,
      ]);
      const candidates = iot.items.find((k) => k.id === d.iotModelId)?.firmwareCandidates ?? [];
      live.device = {
        row, detail: d,
        tiles: deviceTiles(d, newerFirmware(d.firmwareVersion, candidates), now.getTime(), openFaults(events.items), i), sensors: sensorRows(d, i),
        place: unit ? devicePlace(unit, customers, !d.unitId) : null, models: deviceModels(iot.items, d, unit),
        firmware: newerVersions(d.firmwareVersion, candidates), firmwareCard: firmwareCard(d, ops.items, i),
        operations: operationRows(ops.items, d.firmwareVersion, i), calibrations: cals.items.map((c) => calibrationText(c, i)),
        events: eventRows(events.items, new Map(alerts.filter((a): a is ApiAlertLite => !!a).map((a) => [a.id, a])), now.getTime(), i),
      };
    }
  } else if (tab === "firmware") {
    const [campaigns, members] = await Promise.all([
      coreOp<Page<ApiCampaign>>("firmwareCampaigns.list", { limit: 100, sort: { field: "createdAt", direction: "desc" } }),
      optional(coreAll<{ id: string; displayName: string }>("members.list"), []), // who scheduled it, where the session may read members (IR344)
    ]);
    const people = new Map(members.map((m) => [m.id, m.displayName]));
    live.campaigns = campaignRows(campaigns.items, iot.items, i, people);
    const id = live.campaigns.find((c) => c.id === one("campaignId"))?.id ?? live.campaigns[0]?.id;
    if (id) live.campaign = campaignRows([await coreOp<ApiCampaign>("firmwareCampaigns.get", { id })], iot.items, i, people)[0];
  }
  return <DevicesView live={live} />;
}
