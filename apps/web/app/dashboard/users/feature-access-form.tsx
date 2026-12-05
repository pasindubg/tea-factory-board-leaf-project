"use client";

import { useEffect, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { getUserAccessOptions } from "./feature-access-actions";

function FlowSelection({ title, field, options, saved, defaults }: {
  title: string; field: string; options: readonly { key: string; label: string }[]; saved: string[] | null; defaults: readonly string[];
}) {
  const [inherit, setInherit] = useState(saved === null);
  const [selected, setSelected] = useState<readonly string[]>(saved ?? defaults);
  return <fieldset className="space-y-3">
    <legend className="font-semibold">{title}</legend>
    <select name={field + "Mode"} className="rounded border p-2 dark:bg-stone-800" value={inherit ? "inherit" : "select"}
      onChange={event => setInherit(event.target.value === "inherit")}>
      <option value="inherit">Use role defaults</option><option value="select">Choose for this user</option>
    </select>
    <div className="grid gap-2 sm:grid-cols-2">{options.map(option => <label key={option.key} className="flex items-center gap-2">
      <input type="checkbox" name={field} value={option.key} disabled={inherit} checked={(inherit ? defaults : selected).includes(option.key)}
        onChange={event => setSelected(event.target.checked ? [...selected, option.key] : selected.filter(key => key !== option.key))} />
      {option.label}
    </label>)}</div>
    {!options.length && <p>No destinations available for this role.</p>}
  </fieldset>;
}

export function FeatureAccessForm({ id, action, close }: { id: string; action: (form: FormData) => void; close: () => void }) {
  const [options, setOptions] = useState<Awaited<ReturnType<typeof getUserAccessOptions>>>();
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    getUserAccessOptions(id).then(value => { if (current) setOptions(value); })
      .catch(() => { if (current) setError("Could not load access settings. Reopen the panel to retry."); });
    return () => { current = false; };
  }, [id]);
  if (!options) return <p role="status">{error || "Loading access settings…"}</p>;
  return <form action={action} className="space-y-5">
    {options.role === "owner" ? <p>Factory owners have access to every web page.</p> :
      <FlowSelection title="Web pages and related details" field="web" options={options.web} saved={options.webPages} defaults={options.defaultWeb} />}
    <FlowSelection title="Mobile flows" field="mobile" options={options.mobile} saved={options.mobileFlows} defaults={options.defaultMobile} />
    <div className="flex justify-end gap-4"><button type="button" onClick={close}>Cancel</button>
      <SubmitButton pendingText="Saving…" className="rounded-lg bg-green-700 px-4 py-2 text-white">Save access</SubmitButton>
    </div>
  </form>;
}
