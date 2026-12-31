// Enter in a one-line field of a view presses the button that stands beside it (New todo, Add): a
// view of declared components has no form that would do so.

const LINE = "input:is([type=text], [type=search], [type=url], [type=email], [type=number])";

/** The button that Enter in `field` presses: the only one of the field's own row, when it is the
 * row's main one. */
export function besideField(field: Element): HTMLButtonElement | undefined {
  if (!field.matches(LINE) || field.closest("form, [role=dialog]")) return undefined;
  const row = field.closest("[data-slot=field]")?.parentElement;
  const buttons = row?.querySelectorAll<HTMLButtonElement>(":scope button[data-slot=button]");
  const fields = row?.querySelectorAll(LINE);
  const [button] = buttons ?? [];
  if (buttons?.length !== 1 || fields?.length !== 1 || button?.dataset.variant !== "default")
    return undefined;
  return button.disabled ? undefined : button;
}

export function pressOnEnter(e: {
  key: string;
  target: EventTarget;
  defaultPrevented: boolean;
  nativeEvent: { isComposing?: boolean };
  preventDefault(): void;
}): void {
  if (e.key !== "Enter" || e.defaultPrevented || e.nativeEvent.isComposing) return;
  const button = besideField(e.target as Element);
  if (!button) return;
  e.preventDefault();
  button.click();
}
