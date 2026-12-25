/** One gate per list. Block repeat clicks and Enter before React renders the disabled button. */
export function createInlineSubmit(setSaving: (saving: boolean) => void) {
  let pending = false;
  return async (submit: () => Promise<void>) => {
    if (pending) return;
    pending = true;
    setSaving(true);
    try {
      await submit();
    } finally {
      pending = false;
      setSaving(false);
    }
  };
}
