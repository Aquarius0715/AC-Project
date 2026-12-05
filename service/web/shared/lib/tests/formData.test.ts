import { describe, expect, it } from "vitest";
import { formText } from "@ac/web/lib/formData";

// A text field of a submitted form; a missing field and a file are no text.
describe("the text of a form's field", () => {
  it("is its value, or empty when the field is missing or a file", () => {
    const form = new FormData();
    form.set("name", " Lobby ");
    form.set("photo", new File(["x"], "a.png"));
    expect([formText(form, "name"), formText(form, "photo"), formText(form, "other")]).toStrictEqual([" Lobby ", "", ""]);
  });
});
