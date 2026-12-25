"use client";

import { usePathname } from "next/navigation";
import type { ModuleDef } from "@/lib/roles";
import { groupForSectionSlug, navigationHome, visibleSections } from "./section-routes";
import { moduleForPath } from "./navigation-matches";
import { AppNavLink } from "@/components/ui/navigation";

export function SidebarNav({ items }: { items: readonly ModuleDef[] }) {
  const pathname = usePathname() ?? "";

  const sections = visibleSections(items);
  const activeItem = moduleForPath(items, pathname);
  const sectionSlug = pathname.match(/^\/dashboard\/sections\/([^/]+)/)?.[1];
  const selectedGroup = groupForSectionSlug(sectionSlug) ?? activeItem?.group;
  const selected = sections.find(section => section.group === selectedGroup);
  const ungrouped = items.filter((item) => !item.group);

  function renderItem(item: ModuleDef) {
    const active = activeItem?.key === item.key;
    return (
      <AppNavLink
        key={item.key}
        href={item.href}
        data-module-key={item.key}
        active={active}
      >
        <span className="flex-1 text-left">{item.label}</span>
      </AppNavLink>
    );
  }

  if (selected) {
    const home = navigationHome(items);
    return (
      <nav aria-label={`${selectedGroup} navigation`}>
        <AppNavLink href={home.href} compact className="mb-3 gap-2 bg-transparent text-green-800 dark:text-green-300">
          <span aria-hidden="true">‹</span>
          {home.label}
        </AppNavLink>
        <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-[0.12em] text-stone-500 dark:text-stone-400">{selectedGroup}</p>
        <div className="space-y-1.5">{selected.modules.map(renderItem)}</div>
      </nav>
    );
  }

  return (
    <nav aria-label="Main navigation" className="space-y-1">
      {ungrouped.map(renderItem)}
      {sections.map(({ group, href }) => (
        <AppNavLink
          key={group}
          href={href}
          className="rounded-full bg-transparent font-medium text-stone-600 dark:text-stone-400"
        >
          <span className="flex-1 text-left">{group}</span>
          <span aria-hidden="true" className="text-base">›</span>
        </AppNavLink>
      ))}
    </nav>
  );
}
