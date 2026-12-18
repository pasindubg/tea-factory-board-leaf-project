import type { ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { SessionProvider, useSession } from "@/lib/session";
import Login from "@/app/login";
import { SignOutButton } from "@/components/SignOutButton";
import Stock from "@/app/(stock)/home";
import Driver from "@/app/(driver)/home";
import Lines from "@/app/(field)/lines";
import Customers from "@/app/(field)/line/[id]/index";
import Supplier from "@/app/(supplier)/home";
import NewRequest from "@/app/(supplier)/new-request";
import Requests from "@/app/(supplier)/requests";
import Messages from "@/app/(supplier)/messages";
import Collector from "@/app/(app)/home";
import Weigh from "@/app/(app)/weigh";
import Records from "@/app/(app)/records";
import { Redirect, useRoute, useRouter } from "./navigation";
import { NetworkBoundary } from "./network";
import "./shell.css";

const routes: Record<string, { screen: ComponentType; label?: string }> = {
  "/(stock)/home": { screen: Stock },
  "/(driver)/home": { screen: Driver },
  "/(field)/lines": { screen: Lines },
  "/(field)/line": { screen: Customers, label: "Customers" },
  "/(supplier)/home": { screen: Supplier },
  "/(supplier)/new-request": { screen: NewRequest, label: "New request" },
  "/(supplier)/requests": { screen: Requests, label: "My requests" },
  "/(supplier)/messages": { screen: Messages, label: "Messages" },
  "/(app)/home": { screen: Collector },
  "/(app)/weigh": { screen: Weigh },
  "/(app)/records": { screen: Records },
};

function SettingsButton({ route }: { route: string }) {
  const router = useRouter();
  return (
    <button className="mobile-settings-button" onClick={() => router.push(`/settings?from=${encodeURIComponent(route)}`)}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z" />
        <path d="m9.5 3-.6 2.3-1.8 1-2.3-.6-2 3.5 1.7 1.7v2.2l-1.7 1.7 2 3.5 2.3-.6 1.8 1 .6 2.3h5l.6-2.3 1.8-1 2.3.6 2-3.5-1.7-1.7v-2.2l1.7-1.7-2-3.5-2.3.6-1.8-1-.6-2.3z" />
      </svg>
      Settings
    </button>
  );
}

function Settings({ back }: { back: string }) {
  const router = useRouter();
  return (
    <>
      <header className="mobile-bar mobile-app-header">
        <button onClick={() => router.replace(back)} aria-label="Back">‹</button>
        <strong>Settings</strong>
      </header>
      <main className="mobile-content">
        <section className="mobile-settings" aria-label="Account settings">
          <SignOutButton />
        </section>
      </main>
    </>
  );
}

function FieldApp() {
  const route = useRoute();
  const router = useRouter();
  const { loading, profile, flows = [], error, reloadProfile } = useSession();
  if (loading) return <div className="notice" role="status">Signing in…</div>;
  const path = route.split("?")[0];
  const home = flows[0]?.home;
  // Account settings remain available even when no operational flows are enabled.
  if (path === "/settings" && (profile || error)) {
    const from = new URLSearchParams(route.split("?")[1]).get("from");
    return <Settings back={from?.startsWith("/(") ? from : home ?? "/"} />;
  }
  if (error || (profile && !home)) return (
    <>
      <header className="mobile-bar mobile-app-header">
        <strong>Tea Factory Field</strong>
        <SettingsButton route={route} />
      </header>
      {error ? <div className="notice" role="alert">
        <p>{error}</p>
        <button onClick={() => void reloadProfile()}>Try again</button>
      </div> : <div className="notice"><p>No mobile flows are enabled for this account.</p></div>}
    </>
  );
  if (!profile) return route === "/login" ? <Login /> : <Redirect href="/login" />;
  if (!home) return null;
  const flowKey = path.startsWith("/(field)/") ? "registration"
    : path === "/(supplier)/messages" ? "messages"
    : path.startsWith("/(supplier)/") ? "requests"
    : path.startsWith("/(app)/") ? "intake"
    : path.startsWith("/(driver)/") ? "handovers" : path.startsWith("/(stock)/") ? "stock" : null;
  if (!flows.some(flow => flow.key === flowKey)) return <Redirect href={home} />;
  const line = /^\/\(field\)\/line\/[a-f0-9-]+(?:\/new)?$/i.test(path);
  if (line && path.endsWith("/new")) {
    const params = new URLSearchParams(route.split("?")[1]);
    params.set("register", "1");
    return <Redirect href={`${path.slice(0, -4)}?${params}`} />;
  }
  const match = routes[line ? "/(field)/line" : path];
  if (!match) return <Redirect href={home} />;
  const Screen = match.screen;
  return (
    <>
      <header className="mobile-bar mobile-app-header">
        {match.label && path !== home && <button onClick={() => router.replace(line ? "/(field)/lines" : home)} aria-label="Back">‹</button>}
        <strong>{match.label ?? "Tea Factory Field"}</strong>
        <SettingsButton route={route} />
      </header>
      {flows.length > 1 && <nav className="mobile-bar" aria-label="Mobile flows">
        <select aria-label="Switch flow" value={flowKey ?? ""} onChange={e => router.replace(flows.find(f => f.key === e.target.value)!.home)}>
          {flows.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
        </select>
      </nav>}
      <main className="mobile-content"><Screen key={path} /></main>
      {flowKey === "intake" && <nav className="mobile-bar" aria-label="Collector">
        <button onClick={() => router.push("/(app)/home")}>Home</button>
        <button onClick={() => router.push("/(app)/weigh")}>Weigh</button>
        <button onClick={() => router.push("/(app)/records")}>Today</button>
      </nav>}
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <NetworkBoundary><SessionProvider><FieldApp /></SessionProvider></NetworkBoundary>,
);
