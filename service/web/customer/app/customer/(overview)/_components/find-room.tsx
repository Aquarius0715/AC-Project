"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@ac/web/components/I18n";
import { Search } from "@ac/web/components/ui";

/** A complaint names a room ("the meeting room is hot"): typed here, Enter opens Units & locations with its search,
where each AC found opens its control (IR901). The Viewing selects above scope this page's figures instead. */
export function FindRoom() {
  const t = useT();
  const router = useRouter();
  const [q, setQ] = useState("");
  return (
    <form role="search" aria-label={t("Find a room or AC…")} className="w-full sm:w-56" onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`/customer/properties?search=${encodeURIComponent(q.trim())}`); }}>
      <Search placeholder={t("Find a room or AC…")} value={q} onChange={setQ} />
    </form>
  );
}
