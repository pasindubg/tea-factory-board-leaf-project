"use client";

import { createContext, Fragment, useContext, useState, type ReactNode } from "react";
import type { LovOption, LovSourceKey } from "@/lib/framework/lists/list-lov";
import type { EntityListColumn } from "./entity-list";
import { LovCombobox } from "./lov-combobox";

type Changes = Readonly<Record<string, string | undefined>>;
export type Draft<Row> = { row?: Row; rows?: readonly Row[]; changes: Changes };

export type InputSpec = {
  type?: "text" | "date" | "time" | "datetime-local" | "number" | "checkbox" | "textarea" | "email" | "password" | "tel";
  // Only time-out fields can opt in to the exclusive 24:00 boundary.
  allowDayEnd?: boolean;
  autoComplete?: "new-password" | "off";
  inputMode?: "numeric";
  pattern?: string;
  checkedValue?: string;
  formatOnBlur?: (value: string) => string;
  hint?: string;
  name?: string;
  value?: string | number | boolean;
  required?: boolean;
  min?: string | number;
  max?: string | number;
  maxLength?: number;
  step?: string | number;
  placeholder?: string;
  choices?: readonly LovOption[];
  options?: LovOption[];
  source?: LovSourceKey;
  label?: string;
  locked?: boolean;
  output?: string;
  // Only dependent controls need to notify other cells. Plain typing stays local.
  track?: boolean;
  clear?: string[];
  resetKey?: string;
  extra?: (formId: string) => ReactNode;
};
export type InlineField<Row> = InputSpec | ((draft: Draft<Row>) => InputSpec | null);

const DraftContext = createContext<{ changes: Changes; update: (changes: Changes) => void } | null>(null);

export function useDraftState() {
  return useState<Changes>({});
}

export function InlineDraft({ children, state }: { children: ReactNode; state?: ReturnType<typeof useDraftState> }) {
  const local = useDraftState();
  const [changes, setChanges] = state ?? local;
  return (
    <DraftContext.Provider value={{ changes, update: next => setChanges(last => ({ ...last, ...next })) }}>
      {children}
    </DraftContext.Provider>
  );
}

export const cellInput = "block w-full min-w-0 rounded-lg border border-[var(--md-outline-variant)] bg-[var(--md-surface)] px-2 py-1 text-sm";

export function InlineCell<Row>({ column, formId, row, rows }: {
  column: EntityListColumn<Row>; formId: string; row?: Row; rows?: readonly Row[];
}) {
  const draft = useContext(DraftContext);
  if (!draft) throw new Error("Inline editors require an active draft.");
  const { changes, update } = draft;
  const spec = typeof column.input === "function" ? column.input({ row, changes, rows }) : column.input;
  if (!spec) return <span className="text-stone-400">—</span>;

  const name = spec.name ?? column.lovName ?? column.key;
  const display = row == null ? undefined : column.accessor?.(row);
  const stored = row != null && column.lovValue ? column.lovValue(row) : display;
  const value = String(spec.value ?? stored ?? "");
  const source = spec.source ?? column.lovSource;
  const label = spec.label ?? column.label;
  const props = { name, form: formId, required: spec.required, "aria-label": label };
  function change(next: string) {
    if (!spec?.track && !spec?.clear) return;
    const patch: Record<string, string | undefined> = { [column.key]: next };
    for (const key of spec.clear ?? []) patch[key] = row ? "" : undefined;
    update(patch);
  }

  function control() {
    if (!spec) return null;
    if (spec.output != null) return <output aria-label={label}>{spec.output}</output>;
    if (spec.locked && !row) return <span>{value}</span>;
    if (spec.locked) return <>
      <input type="hidden" name={name} form={formId} value={value} />
      <span>{display ?? value}</span>
    </>;
    if (source || spec.options) return (
      <LovCombobox name={name} formId={formId} ariaLabel={label} required={spec.required}
        source={spec.options ? undefined : source} options={spec.options}
        defaultValue={value} defaultLabel={value ? spec.options?.find(o => o.value === value)?.label ?? String(display ?? "") : ""}
        placeholder={spec.placeholder ?? "Select…"} onSelect={option => change(option?.value ?? "")} />
    );
    if (spec.choices) return (
      <select {...props} defaultValue={value} className={cellInput} onChange={e => change(e.target.value)}>
        {spec.choices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
      </select>
    );
    if (spec.type === "time" && spec.allowDayEnd) {
      const dayEnd = (changes[column.key] ?? value) === "24:00";
      return <>
        {dayEnd ? <>
          <input type="hidden" name={name} form={formId} value="24:00" />
          <output aria-label={label}>24:00</output>
        </> : <input {...props} type="time" className={cellInput}
          defaultValue={value === "24:00" ? "" : value} onChange={e => change(e.target.value)} />}
        <label className="mt-1 flex items-center gap-1 text-xs font-normal">
          <input type="checkbox" checked={dayEnd}
            onChange={e => update({ [column.key]: e.target.checked ? "24:00" : value === "24:00" ? "" : value })} />
          End of day (24:00)
        </label>
      </>;
    }
    if (spec.type === "checkbox") return (
      <span className="flex min-h-11 items-center"><input {...props} type="checkbox" value={spec.checkedValue} defaultChecked={value === "true"} /></span>
    );
    if (spec.type === "textarea") return (
      <textarea {...props} rows={1} className={cellInput + " h-11 resize-y focus:h-24"} placeholder={spec.placeholder}
        maxLength={spec.maxLength} defaultValue={value} />
    );
    return <input {...props} type={spec.type ?? "text"} defaultValue={value} placeholder={spec.placeholder}
      min={spec.min} max={spec.max} step={spec.step} maxLength={spec.maxLength} className={cellInput}
      autoComplete={spec.autoComplete} inputMode={spec.inputMode} pattern={spec.pattern}
      onBlur={e => { if (spec.formatOnBlur) e.currentTarget.value = spec.formatOnBlur(e.currentTarget.value); }}
      onChange={e => change(e.target.value)} />;
  }
  return <Fragment key={spec.resetKey ?? name}>
    {control()}
    {spec.hint && <span className="mt-1 block whitespace-normal text-xs font-normal text-stone-500 dark:text-stone-400">{spec.hint}</span>}
    {spec.extra?.(formId)}
  </Fragment>;
}
