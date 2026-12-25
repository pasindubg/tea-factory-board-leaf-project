import { notFound, redirect } from "next/navigation";
import { requirePageAccess } from "@/lib/profile";
import { isCatalogKind } from "@/lib/shared/workforce/catalog";
import { readEditorCatalog } from "@/lib/shared/workforce/catalog-data";
import { BasicDataScreen, WorkReportingTemplates } from "@/lib/modules/workforce/basic-data/screen";

export default async function Page({ params, searchParams }: { params: Promise<{kind: string}>; searchParams: Promise<{template?: string}> }) {
  const { kind } = await params;
  if (!isCatalogKind(kind) || kind === "type-activities") notFound();
  if (kind === "template-fields") {
    const id = (await searchParams).template;
    redirect("/dashboard/basic-data/templates" + (id ? "?template=" + encodeURIComponent(id) : ""));
  }
  const { supabase } = await requirePageAccess("workforce-" + kind);
  if (kind === "templates") {
    const catalog = await readEditorCatalog(supabase, "template-fields");
    return <WorkReportingTemplates key={(await searchParams).template} catalog={catalog} templateId={(await searchParams).template} />;
  }
  const catalog = await readEditorCatalog(supabase, kind);
  return <BasicDataScreen templateId={(await searchParams).template} kind={kind} catalog={catalog} types={[]} />;
}
