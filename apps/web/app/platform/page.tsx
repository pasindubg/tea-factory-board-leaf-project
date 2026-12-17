import { subscriptions } from "@/lib/platform/subscriptions";
import { products, productCatalog } from "@/lib/platform/products";
import { changeModule, logout } from "./actions";

export default async function Platform({ searchParams }: { searchParams: Promise<{ workspace?: string; saved?: string }> }) {
  const workspaces = await subscriptions();
  const query = await searchParams;
  const workspace = workspaces.find(row => row.slug === query.workspace);
  return <main className="mx-auto max-w-3xl space-y-6 px-5 py-10">
    <header className="flex items-center justify-between">
      <p className="font-bold tracking-wide">BLM CLOUD · SOFTWARE OWNER</p>
      <form action={logout}><button className="rounded-lg border px-4 py-2">Sign out</button></form>
    </header>
    <h1 className="text-3xl font-semibold">Business modules</h1>
    <form className="flex flex-wrap items-end gap-3">
      <label className="grow">Workspace
        <select name="workspace" required defaultValue={workspace?.slug ?? ""} className="mt-2 block w-full rounded-lg border bg-transparent p-3">
          <option disabled value="">Choose a business</option>
          {workspaces.map(row => <option key={row.slug} value={row.slug}>{row.slug}{row.active ? "" : " (suspended)"}</option>)}
        </select>
      </label>
      <button className="rounded-lg border px-5 py-3 font-semibold">Open</button>
    </form>
    {workspace && <section className="space-y-4">
      <h2 className="break-all text-xl font-semibold">{workspace.slug}</h2>
      <p>Changes apply to all owners and staff. Enabling a module preserves individual permissions.</p>
      {query.saved && <p role="status">Module settings saved.</p>}
      {products.map(key => {
        const enabled = workspace.modules.includes(key);
        return <form key={key} action={changeModule} className="flex items-center justify-between gap-3 rounded-xl border p-4">
          <input type="hidden" name="workspace" value={workspace.slug}/>
          <input type="hidden" name="product" value={key}/>
          <div><h3 className="font-semibold">{productCatalog[key].name} · {enabled ? "Enabled" : "Disabled"}</h3>
            <p className="mt-1 text-sm opacity-80">{productCatalog[key].detail}</p></div>
          <button disabled={!workspace.active} name="action" value={enabled ? "disable" : "enable"}
            className={`rounded-lg px-4 py-2 font-medium disabled:opacity-40 ${enabled ? "border border-red-500 text-red-600" : "bg-green-800 text-white"}`}>
            {enabled ? "Disable" : "Enable"}
          </button>
        </form>;
      })}
    </section>}
  </main>;
}
