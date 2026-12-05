export default function NoWebAccess() {
  return <main className="mx-auto max-w-md space-y-4 p-8"><h1 className="text-xl font-semibold">No web pages assigned</h1>
    <p>Ask your factory owner to enable a web page for your account.</p>
    <a className="underline" href="/auth/signout">Sign out</a>
  </main>;
}
