"use client";

// Data-source switch for screens: in the Phase 1A demo (DATA_SOURCE=mock) screens keep their fixture data; with
// DATA_SOURCE=API the same screen reads the Core API through the BFF relay.
import { useEffect, useEffectEvent, useState } from "react";
import { z } from "@ac/web/lib/zod";
import { callRelay, OpError } from "@ac/web/lib/ops";
import type { OpCall } from "@ac/web/lib/opTypes";
import { orNull, recover } from "@ac/web/lib/promises";

export interface BffSession { dataSource: "mock" | "api"; signedIn: boolean; role: string | null; membershipId: string | null; clientRole: string | null; serverNow: string | null }

const bffSessionSchema = z.object({
  dataSource: z.enum(["mock", "api"]), signedIn: z.boolean(), role: z.string().nullable(), membershipId: z.string().nullable(), clientRole: z.string().nullable(), serverNow: z.string().nullable(),
}) satisfies z.ZodType<BffSession>;
const MOCK_SESSION: BffSession = { dataSource: "mock", signedIn: false, role: null, membershipId: null, clientRole: null, serverNow: null };

let cached: Promise<BffSession> | null = null;

// invalidation: writes bump the revision so every mounted useOp read refetches (IR71 lists simplified to "all")
let revision = 0;
const watchers = new Set<(r: number) => void>();
export function invalidate() {
  revision += 1;
  watchers.forEach((w) => { w(revision); });
}
function useRevision(): number {
  const [r, setR] = useState(revision);
  useEffect(() => {
    watchers.add(setR);
    return () => {
      watchers.delete(setR);
    };
  }, []);
  return r;
}

/** The wait before the session is read again after the server was not reached; it doubles up to the longest. */
export const SESSION_RETRY_MS = 1000;
const LONGEST_RETRY_MS = 30_000;

async function readBffSession(wait = SESSION_RETRY_MS): Promise<BffSession> {
  const r = await orNull(fetch("/bff/session", { cache: "no-store" }));
  if (!r?.ok) return readBffSessionAfter(wait);
  const session = bffSessionSchema.safeParse(await orNull<unknown>(r.json()));
  return session.success ? session.data : MOCK_SESSION; // an unexpected answer is the mock session
}

/** The server was not reached (offline, a deployment): which data source it has is not known yet, so it is asked again.
Taken for the mock session, the page would show the demo's values until it was reloaded (IR969). */
async function readBffSessionAfter(wait: number): Promise<BffSession> {
  await new Promise<void>((done) => { setTimeout(done, wait); });
  return readBffSession(Math.min(wait * 2, LONGEST_RETRY_MS));
}

export function bffSession(): Promise<BffSession> {
  cached ??= readBffSession();
  return cached;
}

export function useBffSession(): BffSession | null {
  const [s, setS] = useState<BffSession | null>(null);
  useEffect(() => {
    let isLive = true;
    void bffSession().then((v) => { if (isLive) setS(v); }); // bffSession never rejects: a failed read is made again
    return () => {
      isLive = false;
    };
  }, []);
  return s;
}

/** Reads an operation in API mode; returns the mock value in mock mode (and while the data source is unknown).
The fetch result is stored with the request it answers; `loading` is derived (no setState in the effect body). */
export function useOp<T, R>(...[operation, input, mock, map, enabled = true]: [...call: OpCall, mock: R, map: (data: T) => R, enabled?: boolean]): { data: R; loading: boolean; error: OpError | null; source: "mock" | "api" | null } {
  const session = useBffSession();
  const rev = useRevision();
  const request = `${operation}|${JSON.stringify(input)}|${String(rev)}`;
  const [state, setState] = useState<{ request: string | null; data: R; error: OpError | null }>({ request: null, data: mock, error: null });
  const isActive = session?.dataSource === "api" && enabled;
  // callers pass a new input object and an inline projection on every render: the read uses the latest of both, and
  // the request (operation, input and revision) decides when it runs again
  const read = useEffectEvent(() => callRelay<T>(operation, input).then(map));
  useEffect(() => {
    let isLive = isActive; // an inactive read does not run; its cleanup has nothing to stop
    if (isActive) {
      void recover(read()
        .then((data) => { if (isLive) setState({ request, data, error: null }); }), (error: unknown) => { if (isLive) setState((s) => ({ request, data: s.data, error: error instanceof OpError ? error : null })); });
    }
    return () => {
      isLive = false;
    };
  }, [isActive, request]);
  if (session?.dataSource !== "api") return { data: mock, loading: false, error: null, source: session?.dataSource ?? null }; // live mock value
  return { data: state.data, loading: isActive && state.request !== request, error: state.request === request ? state.error : null, source: "api" };
}

/** The business clock for date ranges: the Core API clock in API mode (demo scenario clock), else the browser clock. */
export function useNow(): Date | null {
  const s = useBffSession();
  if (!s) return null;
  return s.serverNow ? new Date(s.serverNow) : new Date();
}
