"use client";

// The register's matches by AC or room name (IR912), under the customer search of Customers & units.
import { Plain } from "@ac/web/components/ui";
import { useT } from "@ac/web/components/I18n";
import { Icon } from "@ac/web/components/Icon";
import { useUrlPatch } from "@ac/web/lib/useUrlPatch";
import { unitHits, type UnitHit } from "@ac/web/lib/assets";

/** The ACs whose name or room matches the register's search, each opening the unit under its customer (IR912): a call
names a room more often than a customer. */
export function UnitHitList({ index, q }: Readonly<{ index: UnitHit[]; q: string }>) {
  const t = useT();
  const nav = useUrlPatch();
  const { hits, total } = unitHits(index, q);
  if (hits.length === 0) return null;
  return (
    <section aria-label={t("ACs matching “{q}”", { q: q.trim() })} className="mb-4">
      <h3 className="mb-2 text-[13px] font-semibold">{t("ACs matching “{q}”", { q: q.trim() })} · {total > hits.length ? t("{n} of {total}", { n: hits.length, total }) : total}</h3>
      <div className="flex flex-col divide-y divide-line rounded-lg border border-line">
        {hits.map((u) => (
          <Plain key={u.id} type="button" className="flex items-center justify-between gap-3 px-3 py-2 text-left hover:bg-surface2" onClick={() => { nav({ customerId: u.customerId, unitId: u.id, tab: null, locationId: null, powerState: null, connections: null, search: null }); }}>
            <span className="min-w-0"><b className="text-[13px]">{u.name}</b><span className="block text-xs text-muted-foreground">{u.customer} · {u.place}</span></span>
            <span className="text-muted-foreground"><Icon name="chevronRight" /></span>
          </Plain>
        ))}
      </div>
    </section>
  );
}
