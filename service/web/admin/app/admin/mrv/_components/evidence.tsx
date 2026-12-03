"use client";

import { useState } from "react";
import { Btn, Check, Plain } from "@ac/web/components/ui";
import { useI18n } from "@ac/web/components/I18n";
import { useOp } from "@ac/web/lib/useOp";
import { evidenceMore, evidenceRows, MAX_EVIDENCE, type ApiEvidencePage } from "@ac/web/lib/mrv";
import { Icon } from "@ac/web/components/Icon";
import { isBefore } from "@ac/web/lib/order";

const NO_CANDIDATES: ApiEvidencePage = { items: [], total: 0 };
type Units = { id: string; label: string }[];
interface Period { unitIds: string[]; from: string; to: string }

/** The candidates of attachments.list for the units and period (IR349), read only while `enabled`. */
function useCandidates({ unitIds, from, to }: Period, enabled: boolean) {
  return useOp<ApiEvidencePage, ApiEvidencePage>("attachments.list", { unitIds, from, to, query: { limit: 100 } }, NO_CANDIDATES, (d) => d, enabled);
}

/** “Evidence to attach” of a new report or version (DD-A14 item 6, Figma Admin 324:2, IR349): the chosen attachments as
chips, and “+ Add evidence” listing the photos of accepted work reports on the draft's units uploaded in its period.
mrv.saveDraft keeps up to 20. */
export function EvidencePicker({ ids, onChange, period, units }: Readonly<{ ids: string[]; onChange: (ids: string[]) => void; period: Period; units: Units }>) {
  const i = useI18n();
  const { t } = i;
  const [open, setOpen] = useState(false);
  const isReady = period.unitIds.length > 0 && !!period.from && !!period.to && isBefore(period.from, period.to);
  const cands = useCandidates(period, isReady && (open || ids.length > 0));
  const rows = evidenceRows(cands.data.items, units, i);
  const more = evidenceMore(cands.data, t);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return (
    <div role="group" aria-label={t("Evidence to attach")}>
      <p className="mb-1 text-[13px] font-semibold">{t("Evidence to attach")}</p>
      <div className="flex flex-wrap items-center gap-2">
        {ids.length === 0 && <span className="text-xs text-muted-foreground">{t("None yet.")}</span>}
        {ids.map((id) => {
          const name = byId.get(id)?.name ?? id.slice(0, 8);
          return (
            <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-surface2 px-2.5 py-1 text-xs">
              {name}<Plain touch type="button" aria-label={t("Remove {name}", { name })} className="text-muted-foreground hover:text-ink" onClick={() => { onChange(ids.filter((x) => x !== id)); }}><Icon name="close" /></Plain>
            </span>
          );
        })}
        {ids.length < MAX_EVIDENCE && <Btn size="sm" variant="ghost" disabled={!isReady} aria-expanded={open} onClick={() => { setOpen((v) => !v); }}><Icon name="add" /> {t("Add evidence")}</Btn>}
      </div>
      {!isReady && <p className="mt-1 text-[11px] text-muted-foreground">{t("Choose the units and the period first: the candidates are their work-report photos.")}</p>}
      {open && isReady && (
        <div className="mt-2 flex flex-col gap-1.5 rounded-xl border border-line p-3">
          {cands.loading ? <p className="text-xs text-muted-foreground">{t("Loading the attachments…")}</p> : null}
          {!cands.loading && cands.error ? <p className="text-xs text-crit">{t("The attachments could not be loaded — try again.")}</p> : null}
          {!cands.loading && !cands.error && more ? <p className="text-xs text-muted-foreground">{more}</p> : null}
          {!cands.loading && !cands.error && rows.length === 0 ? <p className="text-xs text-muted-foreground">{t("No photos of accepted work reports on these units in this period.")}</p> : null}
          {!cands.loading && !cands.error && rows.map((r) => {
              return (
                <Check key={r.id} checked={ids.includes(r.id)} disabled={!ids.includes(r.id) && ids.length >= MAX_EVIDENCE} onChange={(on) => { onChange(on ? [...ids, r.id] : ids.filter((x) => x !== r.id)); }}
                  label={<span><b>{r.name}</b><span className="block text-xs text-muted-foreground">{r.sub}</span></span>} />
              );
            })}
          <p className="text-[11px] text-muted-foreground">{t("Photos of accepted work reports on these units, uploaded in the period (attachments.list). Up to 20.")}</p>
        </div>
      )}
    </div>
  );
}

/** The evidence of a saved report version by name, unit and upload time; an attachment that is no longer a candidate of the report's units and period keeps its ID. */
export function EvidenceList({ ids, period, units }: Readonly<{ ids: string[]; period: Period; units: Units }>) {
  const i = useI18n();
  const { t } = i;
  const cands = useCandidates(period, ids.length > 0);
  if (ids.length === 0) return <p className="text-xs text-muted-foreground">{t("No evidence attached.")}</p>;
  const byId = new Map(evidenceRows(cands.data.items, units, i).map((r) => [r.id, r]));
  return (
    <ul className="flex flex-col gap-1 text-[13px]">
      {ids.map((id) => {
        const r = byId.get(id);
        return <li key={id}>{r ? <><b>{r.name}</b> <span className="text-xs text-muted-foreground">· {r.sub}</span></> : <span className="font-mono text-xs">{id}</span>}</li>;
      })}
    </ul>
  );
}
