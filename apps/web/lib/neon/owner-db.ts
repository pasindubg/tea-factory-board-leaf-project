import "server-only";
import { neon } from "@neondatabase/serverless";
import postgres from "postgres";

let pool: ReturnType<typeof postgres> | null = null;

export async function resolveLoginEmail(username: string, slug?: string): Promise<{ email: string; id: string; slug: string } | null> {
  const url = process.env.NEON_DATABASE_URL;
  if (!url) throw new Error("NEON_DATABASE_URL must be set");

  const sql = neon(url.replace(/^"|"$/g, ""));
  const rows = await sql`select u.email, u.id, w.slug from public.users u
    join public.workspace_settings w using(factory_id)
    join public.workspace_security_policies s using(factory_id)
    where u.username = ${username} and u.active is true and w.active
      and (${slug ?? null}::text is null or w.slug = ${slug ?? null})
    limit 2`;
  if (rows.length !== 1) return null;
  const { email, id, slug: resolved } = rows[0];
  return { email, id, slug: resolved };
}

export function ownerDb() {
  const url = process.env.NEON_DATABASE_URL;
  if (!url) throw new Error("NEON_DATABASE_URL must be set");
  pool ??= postgres(url.replace(/^"|"$/g, ""), { max: 3, prepare: false, idle_timeout: 20 });
  return pool;
}
