import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Building2, Users, Blocks } from "lucide-react";
import { directory } from "@/lib/platform/businesses";
import { automationAccess, subscriptions } from "@/lib/platform/subscriptions";
import { products, productCatalog, productEnabled } from "@/lib/platform/products";
import { changeAutomation, changeModule, logout } from "./actions";
import { BusinessForm } from "./business-form";

const messages = new Map([
  ["automation", "Automation access updated."],
  ["1", "Module settings saved."], ["create", "Business and first owner created."],
  ["add", "Owner added."], ["rename", "Business renamed."],
  ["username", "Username changed. Existing sessions revoked."],
  ["password", "Password reset. Existing sessions revoked."],
]);
const card = "rounded-2xl border border-[var(--md-outline-variant)] bg-[var(--md-surface-container)] p-5";
const heading = "flex items-center gap-2 text-lg font-semibold";

export default async function Platform({ searchParams }: { searchParams: Promise<{ workspace?: string; saved?: string }> }) {
  const query = await searchParams;
  const { businesses, owners } = await directory(query.workspace);
  const business = businesses.find(b => b.slug === query.workspace);
  const grants = business && (await subscriptions()).find(row => row.slug === business.slug);
  const processes = business?.active && grants?.modules.includes("scheduled-automations")
    ? await automationAccess(business.slug) : null;
  const message = messages.get(query.saved ?? "");
  return <main key={randomUUID()} className="mx-auto max-w-6xl space-y-7 px-5 py-8">
    <header className="flex items-center justify-between gap-3">
      <p className="text-xs font-bold tracking-widest text-[var(--md-primary)]">BLM CLOUD · SOFTWARE OWNER</p>
      <form action={logout}><button className="rounded-lg border px-4 py-2 text-sm">Sign out</button></form>
    </header>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-3xl font-semibold">Businesses</h1>
      <BusinessForm action="create"/>
    </div>
    <div className="grid items-start gap-6 md:grid-cols-[16rem_minmax(0,1fr)]">
      <nav aria-label="Businesses" className="max-h-72 space-y-1 overflow-auto md:max-h-[70vh]">
        {businesses.map(row => <Link key={row.slug} href={{pathname:"/platform",query:{workspace:row.slug}}}
          aria-current={row.slug === business?.slug ? "page" : undefined}
          className="block rounded-xl p-3 break-words hover:bg-[var(--md-surface-container-high)] aria-[current=page]:bg-[var(--md-primary-container)] aria-[current=page]:text-[var(--md-on-primary-container)]">
          <span className="font-semibold">{row.name}</span>
          <span className="mt-1 block text-xs opacity-80">{row.slug}{row.active ? "" : " · Suspended"}</span>
        </Link>)}
      </nav>
      {business && grants ? <div key={business.slug} className="min-w-0 space-y-5">
        {message && <p role="status" className="rounded-xl bg-[var(--md-primary-container)] p-3 text-[var(--md-on-primary-container)]">{message}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 break-words"><h2 className="text-2xl font-semibold">{business.name}</h2>
            <p className="mt-1 text-sm opacity-80">{business.slug}</p></div>
          {business.active && <BusinessForm action="rename" workspace={business.slug} business={business.name}/>}
        </div>
        {(!business.active || business.restricted) && <p className={card}>{!business.active ? "Business suspended." : "Sign-in is blocked until MFA and device approval are supported."}</p>}
        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className={heading}><Users size={19}/>Business owners</h2>
            {business.active && <BusinessForm action="add" workspace={business.slug} business={business.name}/>}
          </div>
          {!owners.length && <p className="mt-4 text-sm">No owners assigned.</p>}
          {owners.map(owner => <div key={owner.id} className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--md-outline-variant)] pt-4">
            <div className="min-w-0 break-words"><h3 className="font-semibold">{owner.name}{owner.active ? "" : " · Inactive"}</h3>
              <p className="text-sm">{owner.username || "No username"} · {owner.email}</p></div>
            {business.active && owner.active && <div className="flex flex-wrap gap-2">
              {(["username","password"] as const).map(action => <BusinessForm key={action} action={action} owner={owner} workspace={business.slug} business={business.name}/>)}
            </div>}
          </div>)}
        </section>
        <section className={card}>
          <h2 className={heading}><Blocks size={19}/>Business modules</h2>
          <p className="mt-2 text-sm opacity-80">Changes apply to everyone in this business. Individual permissions are preserved.</p>
          {products.map(key => {
            const granted = grants.modules.includes(key);
            const enabled = productEnabled(grants.modules, key);
            const status = enabled ? "Enabled" : granted ? "Waiting for Workforce Management" : "Disabled";
            return <form key={key} action={changeModule} className="mt-4 flex items-center justify-between gap-3 border-t border-[var(--md-outline-variant)] pt-4">
              <input type="hidden" name="workspace" value={business.slug}/>
              <input type="hidden" name="product" value={key}/>
              <div><h3 className="font-semibold">{productCatalog[key].name} <span className={enabled ? "text-sm text-[var(--md-primary)]" : "text-sm opacity-60"}>· {status}</span></h3>
                <p className="mt-1 text-sm opacity-80">{productCatalog[key].detail}</p>
                {key === "scheduled-automations" && enabled && <p className="mt-1 text-sm">Disabling removes all process grants and their latest results.</p>}
              </div>
              <button disabled={!business.active} name="action" value={granted ? "disable" : "enable"}
                className="rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-40">
                {granted ? "Disable" : "Enable"}
              </button>
            </form>;
          })}
        </section>
        {processes && <section className={card}>
          <h2 className={heading}>Automation Processes</h2>
          <p className="mt-2 text-sm opacity-80">Grant access here. The business owner sets the schedule. Revoking access clears the latest result.</p>
          {!processes.length && <p className="mt-4 text-sm">No deployed programs are available for this business.</p>}
          {processes.map(process => <form key={process.key} action={changeAutomation}
            className="mt-4 flex items-center justify-between gap-3 border-t pt-4">
            <input type="hidden" name="workspace" value={business.slug}/>
            <input type="hidden" name="program" value={process.key}/>
            <label className="font-medium">{process.label} · {process.assigned ? "Assigned" : "Available"}</label>
            <button className="rounded-lg border px-4 py-2 text-sm font-medium" name="action" value={process.assigned ? "revoke" : "grant"}>
              {process.assigned ? "Revoke" : "Grant access"}
            </button>
          </form>)}
        </section>}
      </div> : <section className={card}><h2 className={heading}><Building2 size={20}/>{businesses.length ? "Select a business" : "Create your first business"}</h2>
        <p className="mt-2 text-sm">Manage owner sign-in details and the modules available to each business.</p></section>}
    </div>
  </main>;
}
