"use client";

import { useActionState, useRef, useState } from "react";
import { X } from "lucide-react";
import { saveBusiness } from "./actions";

const labels = {
  create: "Create business", rename: "Rename business", add: "Add owner",
  username: "Change username", password: "Reset password",
};
type Props = {
  action: keyof typeof labels;
  workspace?: string;
  business?: string;
  owner?: { id: string; name: string; username: string | null; email: string };
};
const primary = "rounded-lg bg-[var(--md-primary)] px-4 py-2 text-sm font-semibold text-[var(--md-on-primary)]";
const secondary = "rounded-lg border border-[var(--md-outline-variant)] px-3 py-2 text-sm font-medium hover:bg-[var(--md-surface-container-high)]";
const input = "mt-1 block w-full rounded-lg border border-[var(--md-outline)] bg-[var(--md-surface)] p-2.5 font-normal";

export function BusinessForm(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [version, setVersion] = useState(0);
  return <>
    <button type="button" className={props.action === "create" ? primary : secondary}
      onClick={() => dialog.current?.showModal()}>{labels[props.action]}</button>
    <dialog ref={dialog} className="m-auto max-h-[90dvh] w-[min(94vw,30rem)] rounded-2xl bg-[var(--md-surface)] p-6 text-[var(--md-on-surface)] shadow-xl backdrop:bg-black/60"
      aria-label={labels[props.action]} onClose={() => setVersion(v => v + 1)}>
      <Editor key={version} {...props} close={() => dialog.current?.close()} />
    </dialog>
  </>;
}

function Editor({ action, business, workspace, owner, close }: Props & {close: () => void}) {
  const [error, submit, pending] = useActionState(saveBusiness, "");
  const creating = action === "create";
  const add = creating || action === "add";
  return <form action={submit} className="space-y-4 text-sm [&_label]:block [&_label]:font-medium">
    <div className="flex items-center justify-between">
      <h2 className="text-xl font-semibold">{labels[action]}</h2>
      <button type="button" aria-label="Close" onClick={close} disabled={pending}><X size={20}/></button>
    </div>
    <input type="hidden" name="action" value={action}/>
    {!creating && <><input type="hidden" name="workspace" value={workspace}/>
      <p className="break-words">{business} · {workspace}</p></>}
    {owner && <><input type="hidden" name="owner" value={owner.id}/>
      <p className="break-words font-semibold">{owner.name} · {owner.email}</p>
      <p>This change signs the owner out of existing sessions.</p></>}
    {(creating || action === "rename") && <label>Business name
      <input name="business" className={input} defaultValue={business} maxLength={100} required/></label>}
    {creating && <label>Permanent workspace code
      <input name="workspace" className={input} required maxLength={63} placeholder="e.g. green-valley"/>
    </label>}
    {add && <>
      <label>Owner name<input name="ownerName" className={input} maxLength={100} required/></label>
      <label>Owner email<input name="email" type="email" className={input} autoComplete="off" required maxLength={254}/></label>
    </>}
    {(add || action === "username") && <label>Owner username
      <input name="username" className={input} autoComplete="off" defaultValue={owner?.username ?? ""} minLength={3} maxLength={64} required/>
    </label>}
    {(add || action === "password") && <>
      <label>New password (16–128 characters)<input name="password" type="password" className={input} autoComplete="new-password" minLength={16} maxLength={128} required/></label>
      <label>Confirm password<input name="confirm" type="password" className={input} autoComplete="new-password" required/></label>
    </>}
    {creating && <div className="rounded-xl bg-[var(--md-surface-container)] p-3">
      <label><input type="checkbox" name="passwordOnly" value="yes" className="mr-2"/>Allow password-only sign-in</label>
      <p className="mt-2">Leave unchecked to block sign-in until MFA and device approval are available. All modules start disabled.</p>
    </div>}
    {error && <p role="alert" className="rounded-lg bg-[var(--md-error-container)] p-3">{error}</p>}
    <div className="flex justify-end gap-2">
      <button type="button" className={secondary} onClick={close} disabled={pending}>Cancel</button>
      <button className={primary} disabled={pending}>{pending ? "Saving…" : labels[action]}</button>
    </div>
  </form>;
}
