/**
 * Whether `text` reached the clipboard. The second way is for in-app browsers that have no
 * share sheet and refuse the Clipboard API: a selection copied during the same tap.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Refused, or not there at all (`navigator.clipboard` is undefined).
  }
  const field = document.createElement("textarea");
  const focused = document.activeElement as HTMLElement | null;
  field.value = text;
  field.readOnly = true;
  // Off the page but not hidden, which would leave nothing selected. 16px: iOS zooms in on
  // a smaller field.
  field.style.cssText = "position:fixed;top:0;inset-inline-start:0;opacity:0;font-size:16px";
  document.body.append(field);
  try {
    field.focus({ preventScroll: true });
    field.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    focused?.focus({ preventScroll: true });
  }
}
