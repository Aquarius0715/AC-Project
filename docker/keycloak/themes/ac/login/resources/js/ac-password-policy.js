// The new-password field's checks (IR946): keycloak.v2's password-validation.ftl ran this inline; the template now
// gives the realm's policies as a JSON block and this module checks the field against them when it changes.
import { validatePassword } from "./password-policy.js";

const data = document.getElementById("kc-password-policies");
const field = data?.dataset.field;
const input = field ? document.getElementById(field) : null;
if (data && input) {
  const activePolicies = JSON.parse(data.textContent ?? "[]").filter((p) => p.policy.value !== -1);
  input.addEventListener("change", (event) => {
    const errorContainer = document.getElementById(`input-error-container-${field}`);
    const errors = validatePassword(event.target.value, activePolicies);
    if (errors.length === 0) {
      errorContainer.replaceChildren();
      return;
    }
    const template = document.querySelector("#errorTemplate").content.cloneNode(true);
    const errorList = template.querySelector("ul");
    for (const e of errors) {
      const li = document.querySelector("#errorItemTemplate").content.cloneNode(true).querySelector("li");
      li.textContent = e;
      errorList.appendChild(li);
    }
    errorContainer.replaceChildren(template);
  });
}
