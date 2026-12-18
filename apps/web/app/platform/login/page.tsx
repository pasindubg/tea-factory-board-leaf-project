import { login } from "../actions";

export default async function PlatformLogin({ searchParams }: { searchParams: Promise<{ failed?: string }> }) {
  return <main className="grid min-h-screen place-items-center bg-stone-100 p-6 text-stone-900">
    <form action={login} className="w-full max-w-sm space-y-5 rounded-3xl border border-stone-200 bg-white p-8 shadow-sm">
      <p className="text-sm font-bold tracking-wide text-green-800">BLM CLOUD</p>
      <h1 className="text-2xl font-semibold">Software owner sign-in</h1>
      {(await searchParams).failed && <p role="alert" className="text-red-800">Sign-in failed. Check your account and try again.</p>}
      <label className="block">Email<input required type="email" name="email" autoComplete="username" className="mt-1 block w-full rounded-lg border p-3"/></label>
      <label className="block">Password<input required type="password" name="password" autoComplete="current-password" className="mt-1 block w-full rounded-lg border p-3"/></label>
      <button className="w-full rounded-xl bg-green-800 p-3 font-semibold text-white">Sign in</button>
    </form>
  </main>;
}
