// Liveness only. No environment, dependency or tenant information.
export function GET() {
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
