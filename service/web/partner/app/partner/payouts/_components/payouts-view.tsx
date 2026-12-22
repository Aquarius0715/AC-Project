"use client";

import { useState } from "react";
import { Badge, Banner, Btn, Card, DataTable, EmptyState, Field, Kpi, ListRow, Modal, Page, Select, SummaryList, Textarea, Plain, SearchSelect } from "@ac/web/components/ui";
import { useLocale, useT } from "@ac/web/components/I18n";
import { useAction } from "@ac/web/lib/useAction";
import { useUrlPatch } from "@ac/web/lib/useUrlPatch";
import { textOf, type T } from "@ac/web/lib/i18n";
import { payoutPdf, type ApiPayoutQuestion, type ApiPayoutStatement, type Kpi as KpiRow, type LineRow, type StatementRow } from "@ac/web/lib/partnerPayouts";
import type { ActionFailure } from "@ac/web/lib/actionMessage";
import { oneOf } from "@ac/web/lib/oneOf";
import { codePoints } from "@ac/web/lib/text";
import { askHq } from "../actions";

export interface PayoutsLive {
  periods: { value: string; text: string }[]; period: string; status: string; statements: StatementRow[]; company: string; topics: { id: ApiPayoutQuestion["topic"]; text: string }[];
  selected: null | {
    statement: ApiPayoutStatement; kpis: KpiRow[]; rows: LineRow[]; questions: { id: string; title: string; message: string; state: string; reply: string | null; tone: "warn" | "ok" }[];
    title: string; sub: string; totals: [string, string][];
  };
}

// a line question's state; any other state is answered
const QUESTION_STATE: Record<string, string> = { open: "Question open", adjusted: "Adjusted" };
const refusal = (f: ActionFailure, t: T): string | null => {
  if (f.code === "CONFLICT") return t("The statement changed (or is no longer approved); the page shows the latest state.");
  return f.code === "NOT_FOUND" ? t("This statement or line is not available to your company.") : null;
};

/** Payout statements of the company (FR-P10): approved and paid statements only, lines priced by the rate card,
questions to HQ on a line; corrections come back as adjustments on the next statement. Texts in the user's display
language; the dates come formatted from the loader (IR279). */
export function PayoutsView({ live }: Readonly<{ live: PayoutsLive }>) {
  const t = useT();
  const locale = useLocale();
  const nav = useUrlPatch();
  const [pending, run] = useAction();
  const [ask, setAsk] = useState<null | { lineId: string }>(null);
  const [topic, setTopic] = useState<ApiPayoutQuestion["topic"]>("amount");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const sel = live.selected;
  const isFiltered = !!(live.period || live.status);
  const askable = sel?.rows.filter((r): r is typeof r & { lineId: string } => r.askable && !!r.lineId && !r.question) ?? [];
  const questionError = t("Enter your question (1–2000 characters)");
  const send = () => {
    if (!sel || !ask) return;
    const m = notice.trim();
    if (m.length === 0 || codePoints(m) > 2000) { setError(questionError); return; }
    setError(null);
    run(() => askHq(sel.statement.id, sel.statement.version, ask.lineId, topic, m), t("Question sent — HQ answers on the statement"), () => { setAsk(null); setNotice(""); setRefused(null); },
      (f) => { setRefused(refusal(f, t)); if (f.fieldErrors.message) setError(questionError); });
  };
  // the button is only shown with a statement open, so the caller passes it
  const download = (shown: NonNullable<PayoutsLive["selected"]>) => {
    const url = URL.createObjectURL(new Blob([payoutPdf(shown.statement, shown.rows, live.company, t, locale)], { type: "application/pdf" }));
    const a = document.createElement("a");
    a.href = url; a.download = `statement-${shown.statement.period}-${shown.statement.id.slice(0, 8)}.pdf`; a.click();
    URL.revokeObjectURL(url);
  };
  // before the first statement there is nothing to filter or open: one empty state instead of two and the filters
  const isFirst = live.statements.length === 0 && !isFiltered;
  return (
    <Page>
      {isFirst ? (
        <Card title={t("Statements")}>
          <EmptyState title={t("No statements yet")}>{t("A statement appears here once HQ approves your first one.")}</EmptyState>
          <p className="mt-2 text-[11px] text-muted-foreground">{t("A statement is issued on the 1st for jobs whose report was accepted in the previous month. HQ approves it; payment follows on the 15th. Drafts stay with HQ.")}</p>
        </Card>
      ) : <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-48"><Select value={live.period} onChange={(e) => { nav({ period: e.target.value || null, statementId: null }); }} aria-label={t("Period")}><option value="">{t("Period: {period}", { period: t("All") })}</option>{live.periods.map((p) => <option key={p.value} value={p.value}>{t("Period: {period}", { period: p.text })}</option>)}</Select></div>
        <div className="w-48"><Select value={live.status} onChange={(e) => { nav({ status: e.target.value || null, statementId: null }); }} aria-label={t("Status")}><option value="">{t("Status: All")}</option><option value="approved">{t("Status: {status}", { status: t("Approved") })}</option><option value="paid">{t("Status: {status}", { status: t("Paid") })}</option></Select></div>
        {isFiltered && <Btn size="sm" onClick={() => { nav({ period: null, status: null, statementId: null }); }}>{t("Clear the filters")}</Btn>}
      </div>
      {refused && <Banner tone="crit">{refused}</Banner>}
      {sel && <div className="grid-fluid" style={{ ["--min" as string]: "200px" }}>{sel.kpis.map((k) => <Kpi key={k.label} label={k.label} value={k.value} sub={k.badge ? <Badge tone={k.badge.tone}>{k.badge.label}</Badge> : k.sub} />)}</div>}
      <div className="split-rev">
        <Card title={t("Statements")} className="self-start">
          {/* an empty list here is always a filtered one: unfiltered, isFirst shows the first-statement state instead */}
          {live.statements.length === 0 ? <EmptyState title={t("No statements")}>{t("No statement matches these filters.")}</EmptyState> : (
            <div className="flex flex-col gap-2">{live.statements.map((s) => (
                <ListRow key={s.id} selected={sel?.statement.id === s.id} onClick={() => { nav({ statementId: s.id }); }}><div className="min-w-0 flex-1"><b className="text-[13px]">{s.label}</b><div className="text-[11px] text-muted-foreground">{s.sub}</div></div><Badge tone={s.badge.tone}>{s.badge.label}</Badge></ListRow>
              ))}</div>
          )}
          <p className="mt-2 text-[11px] text-muted-foreground">{t("A statement is issued on the 1st for jobs whose report was accepted in the previous month. HQ approves it; payment follows on the 15th. Drafts stay with HQ.")}</p>
        </Card>
        {sel ? (
          <Card title={sel.title} sub={sel.sub}
            action={<div className="flex items-center gap-2"><Badge tone={sel.statement.status === "paid" ? "ok" : "primary"}>{t(sel.statement.status === "paid" ? "Paid" : "Approved")}</Badge><Btn size="sm" onClick={() => { download(sel); }}>{t("Download PDF")}</Btn></div>}>
            <DataTable rowKey={(r) => r.key} rows={sel.rows} cols={[
              { key: "job", label: t("Job"), render: (r) => <b>{r.job}</b> },
              { key: "work", label: t("Work"), render: (r) => <><div>{r.work}</div>{r.sub && <div className="text-[11px] text-muted-foreground">{r.sub}</div>}</> },
              { key: "accepted", label: t("Accepted"), render: (r) => <span className="whitespace-nowrap">{r.accepted}</span> },
              { key: "status", label: t("Status"), render: (r) => <Badge tone={r.tone}>{r.statusText}</Badge> },
              { key: "amount", label: sel.statement.currency, render: (r) => <span className="font-semibold">{r.amount}</span>, className: "text-right" },
              { key: "action", label: "", render: (r) => {
                const { lineId } = r;
                if (r.question) return <span className="text-[11px] text-muted-foreground">{textOf(QUESTION_STATE, r.question.state, t) ?? t("Answered")}</span>;
                return lineId && r.askable ? <Plain touch type="button" disabled={pending} className="text-xs font-semibold text-primary disabled:opacity-50" onClick={() => { setAsk({ lineId }); setTopic(r.status === "deduction" ? "deduction" : "amount"); setError(null); }}>{t("Ask HQ")}</Plain>
                  : <span className="text-[11px] text-muted-foreground">{r.status === "not_included" ? t("next statement") : ""}</span>;
              } },
            ]} />
            <div className="mt-3"><SummaryList items={[...sel.totals.map(([k, v]): [string, React.ReactNode] => [k, <b key={k}>{v}</b>]), [t("Bank account"), t("set by HQ")]]} /></div>
            <p className="mt-2 text-[11px] text-muted-foreground">{t("Rates come from your rate card with HQ. Only jobs whose report your review accepted are paid; jobs still in review move to the next statement. Amounts are shown in {currency}.", { currency: sel.statement.currency })}</p>
            {sel.questions.length > 0 && <div className="mt-4"><b className="text-[13px]">{t("Questions to HQ")}</b><ul className="mt-1 divide-y divide-line">{sel.questions.map((q) => (
                <li key={q.id} className="py-2 text-[13px]"><div className="flex flex-wrap items-center justify-between gap-2"><span>{q.title}</span><Badge tone={q.tone}>{q.state}</Badge></div><div className="text-xs text-muted-foreground">“{q.message}”{q.reply ? ` — ${t("HQ: {reply}", { reply: q.reply })}` : ""}</div></li>
              ))}</ul></div>}
          </Card>
        ) : <Card title={t("Statement")}><EmptyState title={t("No statement to show")}>{t("Only approved and paid statements are shown; jobs still in review move to the next statement.")}</EmptyState></Card>}
      </div>
      </>}
      <Modal open={!!ask} onClose={() => { setAsk(null); }} title={t("Ask HQ about this line")} footer={<><Btn onClick={() => { setAsk(null); }}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={send}>{t("Send")}</Btn></>}>
        <Field label={t("Line")}><SearchSelect label={t("Line")} value={ask?.lineId ?? ""} onChange={(v) => { setAsk({ lineId: v }); }} options={askable.map((r) => ({ id: r.lineId, label: `${r.job} · ${r.work} · ${r.amount} ${sel?.statement.currency ?? ""}` }))} /></Field>
        <Field label={t("Topic")}><Select value={topic} onChange={(e) => { setTopic(oneOf(live.topics.map((x) => x.id), e.target.value, topic)); }}>{live.topics.map((x) => <option key={x.id} value={x.id}>{x.text}</option>)}</Select></Field>
        <Field label={t("Question (required, 1–2000 characters)")} error={error ?? undefined}><Textarea value={notice} maxLength={2000} onChange={(e) => { setNotice(e.target.value); }} placeholder={t("The 2nd return was caused by a missing part from HQ stock.")} /></Field>
        <Banner>{t("HQ answers on the statement and in the job’s history. If HQ agrees, an adjustment line is added to your next statement; this statement stays approved.")}</Banner>
      </Modal>
    </Page>
  );
}
