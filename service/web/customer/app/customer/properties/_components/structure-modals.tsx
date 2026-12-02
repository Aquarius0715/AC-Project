"use client";

// The owner's own structure on Units & locations (FR-C02, DEC-113, IR929): add a property, a location under a property
// or space, an aircon with a model of HQ's register, and remove what holds nothing and has no history. Each dialog
// keeps its input on a refusal and says why; the server decides (owner only, siblings' names, history, open requests).
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Banner, Btn, Field, Input, Modal, Select, SummaryList } from "@ac/web/components/ui";
import { useT } from "@ac/web/components/I18n";
import { useAction } from "@ac/web/lib/useAction";
import { nameError } from "@ac/web/lib/assets";
import { oneOf } from "@ac/web/lib/oneOf";
import type { ActionFailure } from "@ac/web/lib/actionMessage";
import type { T } from "@ac/web/lib/i18n";
import { codePoints } from "@ac/web/lib/text";
import { addProperty, addSpace, addUnit, removeLocation } from "../actions";

/** A model of HQ's register as the Add aircon dialog lists it. */
export interface ModelChoice { id: string; label: string }
/** Where a location or aircon is added: the property, and the space under it (null for the property itself). */
export interface Place { propertyId: string; spaceId: string | null; where: string; parentKind: "property" | "floor" | "area" | "room" | "space" }
/** What Remove takes away: its kind, ID, shown version and name. */
export interface Removing { kind: "property" | "space" | "unit"; id: string; version: number; name: string; where: string }

const SPACE_KINDS = ["floor", "area", "room", "space"] as const;
type SpaceKind = (typeof SPACE_KINDS)[number];
const SPACE_LABEL: Record<SpaceKind, string> = { floor: "Floor", area: "Area", room: "Room", space: "Space" };
const MAX_ADDRESS = 500;
const ADDED = "“{name}” added";

/** The text of a refused name: a sibling has it, or the general reason. */
function nameRefusal(f: ActionFailure, name: string, t: T): string | undefined {
  if (f.messageKey === "error.duplicateSiblingName") return t("“{name}” already exists there — choose another name. Your input is kept.", { name: name.trim() });
  return f.fieldErrors.name || f.fieldErrors.displayName ? t("1–120 characters") : undefined;
}

/** Add property: a home or office of the customer, with an optional address. */
export function AddPropertyModal({ onClose, onAdded }: Readonly<{ onClose: () => void; onAdded: (id: string) => void }>) {
  const t = useT();
  const [pending, run] = useAction();
  const [kind, setKind] = useState<"home" | "office">("home");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [nameText, setNameText] = useState<string | undefined>();
  const addressText = codePoints(address.trim()) > MAX_ADDRESS ? t("Up to {max} characters", { max: MAX_ADDRESS }) : undefined;
  const save = () => {
    const e = nameError(name, t);
    if (e) { setNameText(e); return; }
    if (addressText) return;
    run(() => addProperty(kind, name, address), t(ADDED, { name: name.trim() }), (v) => { onAdded(v.id); onClose(); }, (f) => { setNameText(nameRefusal(f, name, t)); });
  };
  return (
    <Modal open onClose={onClose} title={t("Add property")} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={save}>{t("Add property")}</Btn></>}>
      <div className="flex flex-col gap-3">
        <Field label={t("Type")}><Select value={kind} onChange={(e) => { setKind(oneOf(["home", "office"] as const, e.target.value, "home")); }}><option value="home">{t("Home")}</option><option value="office">{t("Office")}</option></Select></Field>
        <Field label={t("Name")} hint={t("1–120 characters, unique among your properties.")} error={nameText}><Input value={name} onChange={(e) => { setName(e.target.value); setNameText(undefined); }} /></Field>
        <Field label={t("Address (optional)")} hint={t("Technicians use it to find the place. HQ sets the map pin.")} error={addressText}><Input value={address} onChange={(e) => { setAddress(e.target.value); }} /></Field>
      </div>
    </Modal>
  );
}

/** Add location: a floor or area under a property, a room or space under a floor or area (any kind may be chosen). */
export function AddLocationModal({ place, onClose, onAdded }: Readonly<{ place: Place; onClose: () => void; onAdded: (id: string) => void }>) {
  const t = useT();
  const [pending, run] = useAction();
  const [kind, setKind] = useState<SpaceKind>(place.parentKind === "property" ? "floor" : "room");
  const [name, setName] = useState("");
  const [nameText, setNameText] = useState<string | undefined>();
  const save = () => {
    const e = nameError(name, t);
    if (e) { setNameText(e); return; }
    run(() => addSpace({ propertyId: place.propertyId, parentSpaceId: place.spaceId, kind, name }), t(ADDED, { name: name.trim() }), (v) => { onAdded(v.id); onClose(); }, (f) => { setNameText(nameRefusal(f, name, t)); });
  };
  return (
    <Modal open onClose={onClose} title={t("Add location")} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={save}>{t("Add location")}</Btn></>}>
      <div className="flex flex-col gap-3">
        <SummaryList items={[[t("In"), place.where]]} />
        <Field label={t("Type")}><Select value={kind} onChange={(e) => { setKind(oneOf(SPACE_KINDS, e.target.value, "room")); }}>{SPACE_KINDS.map((k) => <option key={k} value={k}>{t(SPACE_LABEL[k])}</option>)}</Select></Field>
        <Field label={t("Name")} hint={t("1–120 characters, unique among its siblings. HQ and technicians see the new name too.")} error={nameText}><Input value={name} onChange={(e) => { setName(e.target.value); setNameText(undefined); }} /></Field>
      </div>
    </Modal>
  );
}

/** Add aircon: its name and model; it has no device, so it is listed but not controlled until HQ installs one. */
export function AddUnitModal({ place, models, onClose }: Readonly<{ place: Place; models: ModelChoice[]; onClose: () => void }>) {
  const t = useT();
  const [pending, run] = useAction();
  const [name, setName] = useState("");
  const [modelId, setModelId] = useState("");
  const [nameText, setNameText] = useState<string | undefined>();
  const [modelText, setModelText] = useState<string | undefined>();
  const save = () => {
    const e = nameError(name, t);
    setNameText(e ?? undefined);
    setModelText(modelId ? undefined : t("Choose a model"));
    if (e || !modelId) return;
    run(() => addUnit({ propertyId: place.propertyId, spaceId: place.spaceId, displayName: name, modelId }), t(ADDED, { name: name.trim() }), onClose, (f) => {
      setNameText(nameRefusal(f, name, t));
      setModelText(f.fieldErrors.modelId ? t("This model is no longer in the register — choose another.") : undefined);
    });
  };
  return (
    <Modal open onClose={onClose} title={t("Add aircon")} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={save}>{t("Add aircon")}</Btn></>}>
      <div className="flex flex-col gap-3">
        <SummaryList items={[[t("In"), place.where]]} />
        <Field label={t("Name")} hint={t("1–120 characters, unique in this place.")} error={nameText}><Input value={name} onChange={(e) => { setName(e.target.value); setNameText(undefined); }} /></Field>
        <Field label={t("Model")} hint={t("Not in the list? Choose the closest one or ask HQ to add it.")} error={modelText}><Select value={modelId} onChange={(e) => { setModelId(e.target.value); setModelText(undefined); }}><option value="">{t("Choose a model")}</option>{models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</Select></Field>
        <Banner>{t("The aircon is listed for your records. To control it from the app, request an installation: HQ fits an IoT device and a contract covers it.")}</Banner>
      </div>
    </Modal>
  );
}

/** Why a removal was refused, in the customer's words. */
function removeRefusal(f: ActionFailure, kind: Removing["kind"], t: T): string | null {
  switch (f.messageKey) {
    case "error.notEmpty": { return t("It still has rooms or aircons in it — remove them first."); }
    case "error.unitInUse": { return t("This aircon has a contract, jobs or device history, so it stays. Contact HQ if it was removed."); }
    case "error.locationRequested": { return t("An installation request for this place is waiting for HQ — cancel it under Installations first."); }
    case "error.versionConflict": { return t(kind === "unit" ? "Someone changed this AC in the meantime — the page now shows its current name. Your input is kept." : "Someone renamed it in the meantime — the tree now shows the current name. Your input is kept."); }
    default: { return null; }
  }
}

/** Remove: a confirmation naming what goes; a refusal stays in the dialog with its reason. */
export function RemoveModal({ r, onClose, onRemoved }: Readonly<{ r: Removing; onClose: () => void; onRemoved: () => void }>) {
  const t = useT();
  const router = useRouter();
  const [pending, run] = useAction();
  const [refused, setRefused] = useState<string | null>(null);
  const remove = () => {
    run(() => removeLocation(r.kind, r.id, r.version), t("“{name}” removed", { name: r.name }), () => { onRemoved(); onClose(); }, (f) => { setRefused(removeRefusal(f, r.kind, t)); router.refresh(); });
  };
  return (
    <Modal open onClose={onClose} title={t("Remove {name}?", { name: r.name })} footer={<><Btn onClick={onClose}>{t("Keep it")}</Btn><Btn variant="danger" disabled={pending || refused !== null} onClick={remove}>{t("Remove")}</Btn></>}>
      <div className="flex flex-col gap-3">
        <SummaryList items={[[t(r.kind === "unit" ? "AC" : "Location"), r.where]]} />
        {refused ? <Banner tone="warn">{refused}</Banner> : <p className="text-[13px] text-muted-foreground">{t(r.kind === "unit" ? "The aircon leaves your list. This can’t be undone." : "The place leaves your list. This can’t be undone.")}</p>}
      </div>
    </Modal>
  );
}
