// /customer/installations (FR-C20, SCR-C20, DEC-107): in API mode a Server Component checks the session's client role
// (members get the shared Page unavailable view, FORBIDDEN, IR112) and reads installationRequests.list with the names of
// the properties, spaces and models. New requests and cancelling a submitted one are Server Actions (actions.ts); HQ
// decides in Admin › Jobs. propertyId and spaceId (from Units & locations, DEC-113) open the new request there. The
// Phase 1A demo stores nothing: a request needs the Core API.
import { connection } from "next/server";
import { apiMode, coreAll, coreDisplay, corePrincipal } from "@ac/web/lib/dal";
import { i18nOf } from "@ac/web/lib/i18n";
import type { ApiPropertyRow, ApiSpaceRow } from "@ac/web/lib/assets";
import type { ApiCapability } from "@ac/web/lib/devices";
import { requestRows, type InstallationRequest } from "@ac/web/lib/installationRequests";
import { InstallationsDemo } from "./_components/installations-demo";
import { InstallationsView } from "./_components/installations-view";
import { queryReader } from "@ac/web/lib/searchParams";

export default async function CustomerInstallationsPage({ searchParams }: Readonly<PageProps<"/customer/installations">>) {
  await connection();
  if (!apiMode()) return <InstallationsDemo />;
  const me = await corePrincipal();
  if (me.clientRole !== "owner") return <InstallationsView live={null} />;
  const [requests, properties, spaces, models, display] = await Promise.all([
    coreAll<InstallationRequest>("installationRequests.list"), coreAll<ApiPropertyRow>("properties.list"),
    coreAll<ApiSpaceRow>("spaces.list"), coreAll<ApiCapability>("capabilities.list"), coreDisplay(),
  ]);
  const i = i18nOf(display);
  // Units & locations' Request installation (DEC-113): the new-request dialog opens at that property and room
  const one = queryReader(await searchParams);
  const active = { properties: properties.filter((p) => !p.archived), spaces: spaces.filter((s) => !s.archived) };
  const startProperty = active.properties.find((p) => p.id === one("propertyId"));
  const startSpace = active.spaces.find((s) => s.id === one("spaceId") && s.propertyId === startProperty?.id);
  const start = startProperty ? { propertyId: startProperty.id, spaceId: startSpace?.id ?? "" } : null;
  return <InstallationsView live={{ rows: requestRows(requests, { models, properties, spaces }, i), ...active, now: new Date().toISOString(), models, start }} />;
}
