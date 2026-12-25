import Link from "next/link";
import type { ModuleDef } from "@/lib/roles";
import { visibleSections } from "../section-routes";

export function SectionLinks({ items }: { items: readonly ModuleDef[] }) {
  const sections = visibleSections(items);
  if (!sections.length) {
    return <p>No sections are assigned to your account. Contact your business owner for access.</p>;
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {sections.map(({ group, modules, href }) => (
        <Link
          key={group}
          href={href}
          className="block rounded-xl border border-stone-200 bg-white p-5 transition hover:border-green-400 dark:border-stone-700 dark:bg-stone-900"
        >
          <span className="block font-semibold">{group}</span>
          <span className="mt-2 block text-sm text-stone-500 dark:text-stone-400">
            {`${modules.length} ${modules.length === 1 ? "page" : "pages"}`}
          </span>
        </Link>
      ))}
    </div>
  );
}
