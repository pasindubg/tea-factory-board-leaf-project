// All supported clients use the gated web actions or dedicated mobile routes.
// Never forward arbitrary Auth endpoints or provider cookies through the app.
function unavailable() {
  return Response.json({ error: "Use the application sign-in page." }, {
    status: 404, headers: { "Cache-Control": "no-store" },
  });
}

export { unavailable as GET, unavailable as POST };
