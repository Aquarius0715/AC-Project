"use client";
const signOut = "flex w-full items-center gap-2.5 rounded-control px-3 py-2 text-[13px] font-semibold text-crit hover:bg-crit-soft/50";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { isRole, roleConfig, ROLE_KEY, type Role, roleFromPath, type ShellLive, SHARED_PAGES, documentTitle, pageLabel } from "@ac/web/lib/nav";
import { Badge, Banner, Btn, Modal, SummaryList, ToastProvider, cx } from "./ui";
import { Icon, type IconName } from "./Icon";
import { useDemoInbox } from "@ac/web/lib/jobs";
import { QrScan } from "./QrScan";
import { CURRENT_CLIENT } from "@ac/web/lib/clientUsers";
import { setStoredValue, useStoredValue } from "@ac/web/lib/urlState";
import { DEFAULT_DISPLAY, isLocale, LOCALE_KEY, translate, type Display } from "@ac/web/lib/i18n";
import { useNavPending } from "@ac/web/lib/navPending";
import { I18nProvider, useT } from "./I18n";
import { UpdateNotice } from "./UpdateNotice";
import { useBffSession } from "@ac/web/lib/useOp";
import { Sheet, SheetContent } from "@ac/web/components/ui/sheet";
import { Button } from "@ac/web/components/ui/button";
import { Input } from "@ac/web/components/ui/input";
import { lookup } from "@ac/web/lib/lookup";

export function useStoredRole(): Role {
  const pathname = usePathname();
  const fromPath = roleFromPath(pathname);
  const stored = useStoredValue(ROLE_KEY); // last role, external store (no effect)
  const saved = stored !== null && isRole(stored) ? stored : null;
  useEffect(() => {
    if (fromPath) setStoredValue(ROLE_KEY, fromPath); // sync the external system only
  }, [fromPath]);
  return fromPath ?? saved ?? "client";
}

const SHARED = SHARED_PAGES.map((s) => ({ ...s, icon: (s.href === "/notifications" ? "notifications" : "preferences") as IconName }));

function NavLink({ href, label, icon, badge, active, locked }: Readonly<{ href: string; label: string; icon: IconName; badge?: string; active: boolean; locked?: boolean }>) {
  const t = useT();
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={cx("flex items-center gap-2.5 rounded-control px-3 py-2 text-[13px] font-semibold", active ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-[inset_3px_0_0_var(--sidebar-primary)]" : "text-ink hover:bg-surface2", locked && !active && "text-muted-foreground")}>
      <Icon name={icon} className={cx("text-[15px]", active ? "text-primary" : "text-muted-foreground")} />
      <span className="min-w-0 flex-1 leading-tight">{label}</span>
      {/* the screen only says which access is missing: marked before the click, not after (UI/UX loop R55) */}
      {locked && <span title={t("Your role can’t open this")}><Icon name="locked" className="text-[13px] text-muted-foreground" /><span className="sr-only"> · {t("Your role can’t open this")}</span></span>}
      {/* a count, not a severity: red stays for critical and errors (the alert itself carries its severity) */}
      {badge && <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-white">{badge}</span>}
    </Link>
  );
}

interface NavItem { href: string; label: string; icon: IconName; badge?: string; match?: string[]; locked?: boolean }
/** The role's sidebar items with the active one: the longest matching path, where an item whose href carries a query
(Sidebar › Assigned jobs = /technician?tab=all) wins on its path only when the query matches too. */
function RoleNav({ items, base, pathname, search, label }: Readonly<{ items: NavItem[]; base: string; pathname: string; search: string; label: string }>) {
  const query = new URLSearchParams(search);
  const score = (href: string, match?: string[]) => {
    const hits = [href, ...(match ?? [])].filter((h) => {
      const [path = "", q] = h.split("?", 2);
      if (q) return pathname === path && [...new URLSearchParams(q)].every(([k, v]) => query.get(k) === v);
      return path === base ? pathname === path : pathname === path || pathname.startsWith(path + "/");
    });
    return hits.length > 0 ? Math.max(...hits.map((h) => h.length)) : 0;
  };
  const best = Math.max(0, ...items.map((i) => score(i.href, i.match)));
  const activeHref = best ? items.find((i) => score(i.href, i.match) === best)?.href : undefined;
  // two navigation landmarks in the sidebar: each is named, so a screen reader can tell them apart (UI/UX loop R71)
  return <nav aria-label={label} className="flex flex-col gap-0.5">{items.map((i) => <NavLink key={i.href} {...i} active={i.href === activeHref} />)}</nav>;
}
function RoleNavWithQuery(props: Readonly<{ items: NavItem[]; base: string; pathname: string; label: string }>) {
  return <RoleNav {...props} search={useSearchParams().toString()} />; // the search params need a Suspense boundary (static routes)
}

/** The app frame. In API mode the layout passes `live` (IR241): the organization as the scope label, the signed-in user
in the chip, the sidebar badges counted by the Core API (no badge for 0) and the user's display language and time
zone (IR258, IR259); the demo keeps the fixed ones, the language chosen in this browser and Asia/Kuala_Lumpur. */
export function AppShell({ appRole: forced, live, children }: Readonly<{ appRole?: Role; live?: ShellLive; children: React.ReactNode }>) {
  const detected = useStoredRole();
  const role = forced ?? detected;
  const config = roleConfig(role);
  const stored = useStoredValue(LOCALE_KEY);
  const display: Display = live ? live.display : { ...DEFAULT_DISPLAY, locale: isLocale(stored) ? stored : "en" };
  const t = (text: string) => translate(display.locale, text);
  const scope = live ? (live.organization || config.scope).toUpperCase() : config.scope;
  const [roleWord = "", persona = ""] = config.chip.split(" — ", 2);
  const chip = `${t(roleWord)} — ${live ? live.user || t("signed in") : persona}`;
  const count = (href: string) => {
    const badge = lookup(live?.badges ?? {}, href);
    return badge ? String(badge) : undefined;
  };
  const pathname = usePathname();
  const isNavPending = useNavPending();
  const session = useBffSession();
  // API mode is the layout's `live` (IR241), known on the first render, or a session that says so (the shared pages pass
  // no `live` without a session); the session read in the browser is null until it answers, so it
  // alone does not decide the mode (IR716)
  const isApiMode = live !== undefined || session?.dataSource === "api";
  // Users is owner-only (FR-C19): the session's client role in API mode, the demo persona otherwise
  const isOwner = isApiMode ? session?.clientRole === "owner" : CURRENT_CLIENT.role === "owner";
  const [open, setOpen] = useState(false);
  // close the mobile menu when the route changes: adjust state during render (React: "You might not need an effect")
  const [menuPath, setMenuPath] = useState(pathname);
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setOpen(false);
  }
  const [qr, setQr] = useState(false);
  const demoUnread = useDemoInbox(role).unread;
  const demoBadge = demoUnread > 0 ? String(demoUnread) : undefined; // no badge for 0, like the Core API's counts
  const unreadBadge = (href: string) => (live ? count(href) : demoBadge); // the demo counts its own unread

  const items = (live ? config.nav.map((i) => ({ ...i, badge: count(i.href), locked: live.locked?.includes(i.href) ?? false })) : config.nav).map((i) => ({ ...i, label: t(i.label) }));
  // the page's name: the menu item with the longest matching path (/customer/units/x is "Units & locations")
  const label = pageLabel(role, pathname);
  const title = label ? t(label) : "AC Project";
  // the tab's title names the page in the display language after a client-side navigation too (WCAG 2.4.2, IR490)
  useEffect(() => { document.title = documentTitle(role, pathname, display.locale); }, [role, pathname, display.locale]);
  const isDemo = pathname === "/demo";

  const sidebar = (
    <>
          <Link href={config.base} className="mb-3 flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary text-lg text-white"><Icon name="cooling" /></span>
            <span className="leading-tight"><span className="block text-[15px] font-bold">{config.app}</span><span className="block text-[11px] text-muted-foreground">{t(config.sub)}</span></span>
          </Link>
          <div className="px-3 pb-1 text-[10px] font-bold tracking-wider text-muted-foreground">{scope}</div>
          <Suspense fallback={<RoleNav items={items} base={config.base} pathname={pathname} search="" label={t("Main menu")} />}><RoleNavWithQuery items={items} base={config.base} pathname={pathname} label={t("Main menu")} /></Suspense>
          <div className="my-2 border-t border-line" />
          <nav aria-label={t("Account and settings")} className="flex flex-col gap-0.5">
            {role === "client" && isOwner && <NavLink href="/customer/installations" label={t("Installations")} icon="maintenance" active={pathname === "/customer/installations"} />}
            {role === "client" && isOwner && <NavLink href="/customer/users" label={t("Users")} icon="users" active={pathname === "/customer/users"} />}
            {role === "contractor" && <NavLink href="/partner/users" label={t("Users")} icon="users" active={pathname === "/partner/users"} />}
            {SHARED.map((s) => <NavLink key={s.href} {...s} label={t(s.label)} active={pathname === s.href} badge={s.href === "/notifications" ? unreadBadge(s.href) : undefined} />)}
            <Link href="/demo" className={cx("flex items-center gap-2.5 rounded-control px-3 py-2 text-[13px] font-semibold text-warn hover:bg-warn-soft/50", pathname === "/demo" && "bg-warn-soft/60")}>
              <Icon name="demo" className="text-[15px]" />
              <span className="flex-1">{t("Demo controls")}</span>
              <Badge tone="warn">DEMO</Badge>
            </Link>
          </nav>
          <div className="mt-auto pt-4">
            {live ? (
              // API mode (FR-X01, IR250): sign-out ends the BFF session; the full navigation also clears the screen and its cache
              <form action="/bff/auth/logout" method="post"><Input type="hidden" name="csrf_token" value={live.csrf ?? ""} /><Button type="submit" variant="ghost" className={signOut}><Icon name="signOut" className="text-[15px]" />{t("Sign out")}</Button></form>
            ) : <Link href="/login" className={signOut}><Icon name="signOut" className="text-[15px]" />{t("Sign out")}</Link>}
          </div>
    </>
  );

  return (
    <I18nProvider display={display}>
    <ToastProvider>
      {/* keyboard users jump past the sidebar and the header to the page (UIUX accessibility, IR568) */}
      {/* focus moves in code, not by the #main fragment: a fragment would enter the URL, which holds the screens' state,
          and the router's own fragment handling moved focus again after it */}
      <a href="#main" onClick={(e) => { e.preventDefault(); document.querySelector<HTMLElement>("#main")?.focus(); }}
        className="fixed top-3 left-3 z-[70] -translate-y-24 rounded-control bg-primary px-3.5 py-2 text-[13px] font-semibold text-white shadow-md transition-transform focus:translate-y-0">{t("Skip to main content")}</a>
      <div className="min-h-dvh lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
        {/* the sidebar: in the page from lg up, in a sheet opened by the menu button below (shadcn/ui Sheet, DEC-75) */}
        <aside className="hidden flex-col gap-1 overflow-y-auto border-r border-line bg-surface p-4 lg:sticky lg:top-0 lg:flex lg:h-dvh">{sidebar}</aside>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="left" showCloseButton={false} aria-label={t("Menu")} className="gap-1 overflow-y-auto bg-surface p-4 data-[side=left]:w-[260px] lg:hidden">{sidebar}</SheetContent>
        </Sheet>

        <div className="flex min-w-0 flex-col">
          <header className={cx("sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b px-4 backdrop-blur sm:px-6 lg:px-8", isDemo ? "border-[#fdba74] bg-warn-soft" : "border-line bg-surface/95")}>
            <div className="flex min-w-0 items-center gap-3">
              <Button variant="outline" size="icon" aria-label={t("Open menu")} onClick={() => { setOpen(true); }} className="size-9 rounded-control lg:hidden"><Icon name="menu" /></Button>
              {/* Demo controls are always labelled demo (FR-X05, Figma 10e) */}
              <h1 className={cx("flex min-w-0 items-center gap-2 text-[15px] font-bold", isDemo && "text-warn")}>{isDemo && <Icon name="demo" />}<span className="truncate">{title}</span>{isDemo && <Badge tone="warn" className="uppercase tracking-wide max-sm:hidden">{t("Always labelled demo")}</Badge>}</h1>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {role === "technician" && <Btn size="sm" onClick={() => { setQr(true); }} aria-label={t("Scan QR")} className="gap-1.5 font-bold"><Icon name="qr" /> <span className="max-sm:hidden">{t("Scan QR")}</span></Btn>}
              <span className="inline-flex items-center gap-1.5 rounded-control bg-surface2 px-3 py-1.5 text-xs font-semibold"><Icon name="account" /> <span className="max-sm:hidden">{chip}</span><span className="sm:hidden">{chip.split(" — ", 1)[0]}</span></span>
            </div>
          </header>
          {/* the app was deployed since this page loaded: offer a reload (IR856) */}
          <UpdateNotice />
          {/* a filter, tab or selection change waits for the server's render: a thin line says it is on its way (UI/UX loop R76) */}
          {isNavPending && <div role="progressbar" aria-label={t("Loading")} className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 animate-pulse bg-primary" />}
          <main id="main" tabIndex={-1} aria-busy={isNavPending} className="min-w-0 flex-1 px-4 py-5 outline-none sm:px-6 lg:px-8">{children}</main>
        </div>
      </div>
      {role === "technician" && isApiMode && <QrScan open={qr} onClose={() => { setQr(false); }} />}
      <Modal open={qr && !isApiMode} onClose={() => { setQr(false); }} title="Scan unit QR" footer={<><Btn onClick={() => { setQr(false); }}>Close</Btn><Link href="/technician/jobs/job-contractor-a" onClick={() => { setQr(false); }} className="inline-flex items-center rounded-control border border-primary bg-primary px-3.5 py-2 text-[13px] font-semibold text-white">Open job <Icon name="arrowRight" /></Link></>}>
        <div className="grid h-40 place-items-center rounded-xl bg-ink/90 text-xs text-white">[ camera preview ]</div>
        <SummaryList items={[["Result", <Badge key="m" tone="ok" icon="check">Matched</Badge>], ["Label", "AC-QR-online-rto · scanned 10:04"], ["Unit", "Bedroom AC · unit-online-rto · customer-a · Home A › 1F › Bedroom"], ["Your job today", "job-contractor-a"]]} />
        <Banner>Units outside your assignments show “Not in your assignments” (NOT_FOUND).</Banner>
      </Modal>
    </ToastProvider>
    </I18nProvider>
  );
}
