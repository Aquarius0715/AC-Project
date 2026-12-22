"use client";

import { useEffect, useRef, useState } from "react";
import { Banner, Btn, Card, TextLink } from "@ac/web/components/ui";
import { useI18n } from "@ac/web/components/I18n";
import { actionMessage, type ActionFailure } from "@ac/web/lib/actionMessage";
import { domainError } from "@ac/web/lib/domainError";
import { explainedSchema, type CustomerExplain, type Explained, type HqExplain } from "@ac/web/lib/explanation";
import { showTime } from "@ac/web/lib/i18n";
import { orNull } from "@ac/web/lib/promises";

type State = { step: "idle" | "reading" } | { step: "done"; answer: Explained } | { step: "failed"; failure: ActionFailure };

type Request = HqExplain | CustomerExplain;

async function read(request: Request, signal: AbortSignal): Promise<State> {
  const res = await orNull(fetch("/bff/explain", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request), signal }));
  const body: unknown = res && await orNull<unknown>(res.json());
  const answer = explainedSchema.safeParse(body);
  return res?.ok && answer.success ? { step: "done", answer: answer.data } : { step: "failed", failure: domainError(res?.ok ? null : body) };
}

/** The AI explanation of a unit or of a home page (IR1064, IR1065), written when asked for: each one takes the model some
seconds. The page gives the card a `key` of what it explains, so another unit or period starts without the last one's
text; leaving ends the request. `help` is where the reader asks for a check, beside something to check. */
export function ExplainCard({ request, hint, help }: Readonly<{ request: Request; hint: string; help?: { href: string; text: string } }>) {
  const { t, display } = useI18n();
  const [state, setState] = useState<State>({ step: "idle" });
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => { running.current?.abort(); }, []);
  const start = () => {
    const controller = new AbortController();
    running.current = controller;
    setState({ step: "reading" });
    void read(request, controller.signal).then((next) => { if (!controller.signal.aborted) setState(next); });
  };
  const isReading = state.step === "reading";
  const again = state.step === "done" ? "Explain again" : "Explain";
  return (
    <Card title={t("AI explanation")} sub={hint}
      action={<Btn size="sm" disabled={isReading} onClick={start}>{t(isReading ? "Explaining…" : again)}</Btn>}>
      <div aria-live="polite" aria-busy={isReading}>
        {isReading && <p className="text-[13px] text-muted-foreground">{t("The AI is reading the data. This can take up to a minute.")}</p>}
        {state.step === "failed" && <Banner tone="warn">{actionMessage(state.failure, t)}</Banner>}
        {state.step === "done" && <Answer x={state.answer} asOf={showTime(state.answer.asOf, display)} help={help} />}
      </div>
    </Card>
  );
}

function Answer({ x, asOf, help }: Readonly<{ x: Explained; asOf: string; help: { href: string; text: string } | undefined }>) {
  const { t } = useI18n();
  const e = x.explanation;
  return (
    <div className="flex flex-col gap-3 text-[13px]">
      <p className="text-sm font-semibold">{e.summary}</p>
      <div className="grid gap-x-6 gap-y-3 md:grid-cols-2">
        <Part title={t("State now")}><p>{e.now}</p></Part>
        <Part title={t("What changed")}><p>{e.changes}</p></Part>
        <Part title={t("To check")}>{e.attention.length > 0 ? <><Lines items={e.attention} />{help && <TextLink href={help.href} className="mt-1 inline-block">{help.text}</TextLink>}</> : <p>{t("Nothing in the data needs attention.")}</p>}</Part>
        {e.limits.length > 0 && <Part title={t("What the data cannot tell")}><Lines items={e.limits} /></Part>}
      </div>
      {x.unverified.length > 0 && <Banner tone="warn">{t("Not in the data, check before use: {figures}", { figures: x.unverified.join(" · ") })}</Banner>}
      <p className="text-[11px] text-muted-foreground">{t("Written by AI from the data at {time}. It can be wrong: check the figures on the screens before acting on it.", { time: asOf })}</p>
    </div>
  );
}

const Part = ({ title, children }: Readonly<{ title: string; children: React.ReactNode }>) => <section><h3 className="mb-1 text-xs font-semibold text-muted-foreground">{title}</h3>{children}</section>;
const Lines = ({ items }: Readonly<{ items: string[] }>) => <ul className="list-disc space-y-1 pl-4">{items.map((v) => <li key={v}>{v}</li>)}</ul>;
