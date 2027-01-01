import "server-only";

type Deployment = {factoryId: string; key: string; label: string; login: string};

// Set by the deployment operator per Vercel environment. The browser can
// select an offered program, but cannot supply its login, target or code.
export function deployedPrograms(raw = process.env.BLM_AUTOMATION_DEPLOYMENTS): Deployment[] {
  if (!raw) return [];
  const entries: unknown = JSON.parse(raw);
  if (!Array.isArray(entries) || entries.length > 100) throw new Error("Invalid automation catalog.");
  const bindings = new Set<string>();
  const logins = new Set<string>();
  return entries.map(entry => {
    if (!entry || typeof entry !== "object" || Object.keys(entry).sort().join() !== "factoryId,key,label,login") {
      throw new Error("Invalid automation deployment.");
    }
    const {factoryId,key,label,login} = entry;
    if (typeof factoryId !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(factoryId) ||
        typeof key !== "string" || !/^[a-z][a-z0-9-]{0,47}$/.test(key) ||
        typeof label !== "string" || !label.trim() || label.length > 80 ||
        typeof login !== "string" || !/^blm_run_[a-z0-9_]{1,48}$/.test(login) ||
        !login.startsWith("blm_run_" + factoryId.replaceAll("-", "") + "_") ||
        logins.has(login) || bindings.has(factoryId + "/" + key)) {
      throw new Error("Invalid automation deployment.");
    }
    logins.add(login);
    bindings.add(factoryId + "/" + key);
    return {factoryId,key,label,login};
  });
}
