// The sign-in pages' scripts as a file (IR946). keycloak.v2's template ran them inline and in event-handler attributes,
// which a Content-Security-Policy without 'unsafe-inline' refuses; the AC Project templates mark the elements instead,
// and this module does what those scripts did. Values come from the page's data attributes.
import { checkAuthSession, startSessionPolling } from "./authChecker.js";

const root = document.documentElement;
const { kcDarkMode, kcSsoTabsUrl, kcAuthSession } = root.dataset;

// the dark look follows the system setting
if (kcDarkMode) {
  const dark = window.matchMedia("(prefers-color-scheme: dark)");
  const follow = (on) => root.classList.toggle(kcDarkMode, on);
  follow(dark.matches);
  dark.addEventListener("change", (event) => follow(event.matches));
}

// a sign-in finished in another tab continues this one; a page of an older sign-in attempt reloads
if (kcSsoTabsUrl) startSessionPolling(kcSsoTabsUrl);
if (kcAuthSession) checkAuthSession(kcAuthSession);

document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  // a link followed once: a second click does nothing
  const once = event.target.closest("a[data-once-link]");
  if (once) {
    if (once.getAttribute("aria-disabled") === "true") {
      event.preventDefault();
      return;
    }
    const { disabledClass } = once.dataset;
    if (disabledClass) once.classList.add(...disabledClass.trim().split(/\s+/));
    once.setAttribute("role", "link");
    once.setAttribute("aria-disabled", "true");
    return;
  }
  // "restart sign-in" beside the e-mail address
  const restart = event.target.closest("[data-kc-href]");
  if (restart) {
    window.location.href = restart.dataset.kcHref;
    return;
  }
  // "try another way" and "switch organization" post their own form
  const submit = event.target.closest("[data-kc-submit-form]");
  if (submit) {
    event.preventDefault();
    document.forms.namedItem(submit.dataset.kcSubmitForm)?.requestSubmit();
    return;
  }
  // the one-time code device to use, when the account has more than one
  const otp = event.target.closest("[data-kc-otp-id]");
  if (otp) {
    document.getElementById("selectedCredentialId").value = otp.dataset.kcOtpId;
    const selected = otp.dataset.kcOtpSelected;
    if (selected) {
      for (const el of document.querySelectorAll("[data-kc-otp-id]")) el.classList.remove(selected);
      otp.classList.add(selected);
    }
  }
});

// the language choice opens the page in that language: a page of a realm on this server, nothing else
const REALM_PAGE = /^\/realms\/[\w./?=&%:~+-]+$/;
document.addEventListener("change", (event) => {
  const select = event.target;
  if (!(select instanceof HTMLSelectElement) || !select.matches("[data-kc-navigate]")) return;
  const page = select.value;
  if (REALM_PAGE.test(page)) window.location.href = page;
});

// a form sent once: its sign-in button is disabled while the next page loads
document.addEventListener("submit", (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches("[data-kc-disable-submit]")) return;
  const button = form.elements.namedItem("login");
  if (button instanceof HTMLButtonElement || button instanceof HTMLInputElement) button.disabled = true;
});

// after a posted form, the address is the page's own, without the one-time session_code, so a reload does not send the
// form again: Keycloak adds an inline script for this to the answer of a POST, which the policy refuses
function ownAddress() {
  if (!new URL(window.location.href).searchParams.has("session_code")) return;
  const form = document.querySelector("form[action*='/login-actions/']");
  const next = new URL(form?.getAttribute("action") ?? window.location.href, window.location.href);
  next.searchParams.delete("session_code");
  if (next.origin === window.location.origin) window.history.replaceState({}, "", next);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ownAddress);
else ownAddress();
