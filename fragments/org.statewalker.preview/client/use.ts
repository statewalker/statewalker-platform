// Using the previewed page as a person would, for an agent (`UsePage`): what of it can be used, by
// role and name, and one step on it. In the page's own script (`frame.ts`), which the studio asks.
// The page's own focus is left alone: the person may be typing in the studio meanwhile.

import { MAX_CONTROL_TEXT, MAX_CONTROLS, MAX_OPTIONS, type PageControl } from "../src/api.js";

const isLine = (value: unknown): value is string =>
  typeof value === "string" && value.length <= MAX_CONTROL_TEXT;

/** What of `value`, told by the page, are controls: it may post what it likes. */
export function controlsTold(value: unknown): PageControl[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_CONTROLS).flatMap((one) => {
    const { role, name, nth, value, checked, disabled, options, to } = (one ?? {}) as Record<
      string,
      unknown
    >;
    if (!isLine(role) || !isLine(name)) return [];
    return [
      {
        role,
        name,
        ...(Number.isInteger(nth) ? { nth: nth as number } : {}),
        ...(isLine(value) ? { value } : {}),
        ...(typeof checked === "boolean" ? { checked } : {}),
        ...(disabled === true ? { disabled } : {}),
        ...(Array.isArray(options)
          ? { options: options.filter(isLine).slice(0, MAX_OPTIONS) }
          : {}),
        ...(isLine(to) ? { to } : {}),
      },
    ];
  });
}

/** Of the page's script (`tell`: tells the studio; `reactOf` of the chooser's): `controls()`, and
 * `take(id, step)`, which tells `acted` once the step is done, or why it can't be. */
export const userScript = `
  // ---- used by an agent
  const line = (value) => String(value || "").replace(/\\s+/g, " ").trim().slice(0, ${MAX_CONTROL_TEXT});
  const FIELDS = { checkbox: "checkbox", radio: "radio", range: "slider", number: "spinbutton", search: "searchbox", button: "button", submit: "button", reset: "button", image: "button" };
  const roleOf = (e) => {
    const said = line(e.getAttribute("role")).split(" ")[0];
    if (said) return said;
    const tag = e.localName;
    if (tag === "a" && e.hasAttribute("href")) return "link";
    if (tag === "button" || tag === "summary") return "button";
    if (tag === "input") return e.type === "hidden" || e.type === "file" ? "" : FIELDS[e.type] || "textbox";
    if (tag === "textarea") return "textbox";
    if (tag === "select") return e.multiple || e.size > 1 ? "listbox" : "combobox";
    if (e.isContentEditable && !(e.parentElement && e.parentElement.isContentEditable)) return "textbox";
    const props = reactOf(e, "Props");
    // (React gives the element it draws in a listener that does nothing)
    const own = e.onclick && !props && !reactOf(e, "Container");
    return own || (props && props.onClick) ? "other" : "";
  };
  const USED = ["button", "link", "textbox", "searchbox", "spinbutton", "slider", "checkbox", "radio", "switch", "combobox", "listbox", "option", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "treeitem", "other"];
  // a label around its field says what it is for, not what it holds
  const saidBy = (label) => {
    const copy = label.cloneNode(true);
    for (const field of copy.querySelectorAll("select, textarea, input, button")) field.remove();
    return copy.textContent;
  };
  const labelOf = (e) => {
    const by = (e.getAttribute("aria-labelledby") || "").split(/\\s+/).map((id) => id && document.getElementById(id)).filter(Boolean);
    const field = "value" in e && e.localName !== "button";
    const image = e.querySelector("img[alt], [aria-label], svg title");
    return line(
      by.map((x) => x.textContent).join(" ") ||
        e.getAttribute("aria-label") ||
        (e.labels && [...e.labels].map(saidBy).join(" ")) ||
        (field ? (FIELDS[e.type] === "button" ? e.value || e.alt || e.type : "") : e.innerText) ||
        (!field && image && (image.getAttribute("alt") || image.getAttribute("aria-label") || image.textContent)) ||
        e.getAttribute("placeholder") || e.getAttribute("title") || e.getAttribute("name"),
    );
  };
  // shown at all, scrolled to or not
  const usable = (e) => !e.closest("[inert]") && (e.checkVisibility ? e.checkVisibility({ visibilityProperty: true }) : e.getClientRects().length > 0);
  const offOf = (e) => e.matches(":disabled") || e.getAttribute("aria-disabled") === "true";
  const outOf = (e) => {
    const link = e.closest("a[href]");
    if (link && (link.origin !== location.origin || (link.target && !/^_(self|top|parent)$/i.test(link.target)))) return link.href;
    const form = e.form && FIELDS[e.type] === "button" && e.type !== "button" && e.type !== "reset" ? e.form : undefined;
    // (a field named "action" hides the form's own)
    const to = form && new URL((e.getAttribute("formaction") || form.getAttribute("action") || ""), document.baseURI);
    return to && to.origin !== location.origin ? to.href : undefined;
  };
  const all = () => {
    const counts = new Map();
    const found = [];
    for (const element of document.querySelectorAll("body *")) {
      const role = roleOf(element);
      if (!USED.includes(role) || !usable(element)) continue;
      const name = labelOf(element);
      if (role === "other" && !name) continue;
      const key = role + "\\n" + name;
      const nth = (counts.get(key) || 0) + 1;
      counts.set(key, nth);
      found.push({ element, role, name, nth, key });
    }
    return found.map((x) => ({ ...x, only: counts.get(x.key) === 1 }));
  };
  const controls = () =>
    all().slice(0, ${MAX_CONTROLS}).map(({ element: e, role, name, nth, only }) => {
      const value = e.type === "password" || FIELDS[e.type] === "button" || role === "checkbox" || role === "radio" ? undefined
        : e.localName === "select" ? line([...e.selectedOptions].map((o) => o.label).join(", "))
        : e.localName === "input" || e.localName === "textarea" ? line(e.value)
        : e.isContentEditable ? line(e.innerText) : undefined;
      const checked = e.type === "checkbox" || e.type === "radio" ? e.checked : e.hasAttribute("aria-checked") ? e.getAttribute("aria-checked") === "true" : undefined;
      return {
        role, name, value, checked,
        nth: only ? undefined : nth,
        disabled: offOf(e) || undefined,
        options: e.localName === "select" ? [...e.options].slice(0, ${MAX_OPTIONS}).map((o) => line(o.label)) : undefined,
        to: role === "link" && e.localName === "a" ? line(e.origin === location.origin ? e.pathname + e.search + e.hash : e.href) : undefined,
      };
    });
  const find = ({ role, name, nth }) => {
    const want = line(name).toLowerCase();
    if (!want) return "It needs the name of what to use";
    const those = all().filter((x) => !role || x.role === role);
    const same = those.filter((x) => x.name.toLowerCase() === want);
    const like = same.length ? same : those.filter((x) => x.name.toLowerCase().includes(want));
    const what = (role ? role + " " : "") + JSON.stringify(line(name));
    if (!like.length) return "The page has no " + what + " to use";
    if (like.length > 1 && !nth) return "The page has " + like.length + " times " + what + ": say which, by nth or role";
    const one = like[(nth || 1) - 1];
    if (!one) return "The page has " + what + " only " + like.length + " times";
    return offOf(one.element) ? what + " is disabled" : one.element;
  };
  const press = (e) => {
    const r = e.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    const pointer = { ...at, pointerId: 1, pointerType: "mouse", isPrimary: true };
    e.dispatchEvent(new PointerEvent("pointerover", pointer));
    e.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
    e.dispatchEvent(new MouseEvent("mousedown", { ...at, buttons: 1, detail: 1 }));
    e.dispatchEvent(new PointerEvent("pointerup", pointer));
    e.dispatchEvent(new MouseEvent("mouseup", { ...at, detail: 1 }));
    e.click();
  };
  const fire = (e, type, make = Event) => e.dispatchEvent(new make(type, { bubbles: true }));
  // through the element's own setter: React keeps one of its own on the element, and would see no change
  const put = (e, name, value) => {
    const proto = { input: HTMLInputElement, textarea: HTMLTextAreaElement, select: HTMLSelectElement }[e.localName].prototype;
    Object.getOwnPropertyDescriptor(proto, name).set.call(e, value);
  };
  const STEPS = {
    click: (e) => press(e),
    type: (e, { text = "", enter }) => {
      const field = e.localName === "textarea" || (e.localName === "input" && !["checkbox", "radio"].includes(e.type) && FIELDS[e.type] !== "button");
      if (!field && !e.isContentEditable) return "Nothing can be typed there: it is no field";
      if (e.readOnly) return "It can only be read";
      fire(e, "focusin", FocusEvent);
      if (field) put(e, "value", text);
      else e.textContent = text;
      if (field && e.value !== text && text) {
        fire(e, "input");
        return "The field takes no " + JSON.stringify(line(text)) + " (it is a field for " + e.type + ")";
      }
      e.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      fire(e, "change");
      if (enter) {
        const key = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
        const goes = e.dispatchEvent(new KeyboardEvent("keydown", key));
        e.dispatchEvent(new KeyboardEvent("keyup", key));
        if (goes && e.localName === "input" && e.form) e.form.requestSubmit();
      }
      fire(e, "focusout", FocusEvent);
    },
    choose: (e, { text = "" }) => {
      if (e.localName !== "select") return "It is no list of options: click it, then the option";
      const want = line(text).toLowerCase();
      const option = [...e.options].find((o) => line(o.label).toLowerCase() === want || o.value === text);
      if (!option || option.disabled) return "It has no option " + JSON.stringify(line(text));
      if (e.multiple) option.selected = true;
      else put(e, "value", option.value);
      fire(e, "input");
      fire(e, "change");
    },
  };
  // the person sees where it happens, a moment before it does
  const SEEN = 350;
  const take = (id, step) => {
    const e = Object.hasOwn(STEPS, step.do) ? find(step) : "There is no such step";
    const say = (problem) => tell({ kind: "acted", id, problem: problem && problem.slice(0, 500) });
    if (typeof e === "string") return say(e);
    const out = step.do === "click" && outOf(e);
    if (out) return say("It leads out of the page, to " + out.slice(0, 200) + ": that is not followed here");
    e.scrollIntoView({ block: "nearest", inline: "nearest" });
    const mark = document.createElement("div");
    const r = e.getBoundingClientRect();
    mark.style.cssText = "all:initial;position:fixed;box-sizing:border-box;pointer-events:none;z-index:2147483647;border:2px solid #2563eb;border-radius:4px;background:rgb(37 99 235 / .15)";
    Object.assign(mark.style, { left: r.left - 3 + "px", top: r.top - 3 + "px", width: r.width + 6 + "px", height: r.height + 6 + "px" });
    document.documentElement.append(mark);
    setTimeout(() => {
      mark.remove();
      say(e.isConnected ? STEPS[step.do](e, step) : "It went away before it was used");
    }, SEEN);
  };
`;
