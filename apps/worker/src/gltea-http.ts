import { parse } from "parse5";
import { attr, elements, text, type Node, factory } from "./gltea-dom.js";
import { CookieJar } from "tough-cookie";
import { readHistory, shiftStart } from "./gltea-history.js";

const origin = "https://www.gltea.lk";
const paths = ["/", "/login.php", "/welcome.php", "/home.php", "/kumudu.php", "/qviewallktf.php"];
const maxBytes = 8_000_000;

function checkedUrl(base: string, destination: string) {
  const url = new URL(destination, base);
  if (url.origin !== origin || url.username || url.password || url.search || url.hash ||
      !paths.includes(url.pathname)) throw new Error("Unapproved GLTea destination");
  return url.href;
}

type Page = { document: Node; url: string };
function form(page: Page, name: string, path: string, values: Record<string,string>) {
  const forms = elements(page.document, "form").filter(f => attr(f, "name") === name || attr(f, "id") === name);
  const f = forms[0];
  if (forms.length !== 1 || attr(f, "method")?.toLowerCase() !== "post" ||
      checkedUrl(page.url, attr(f, "action") || page.url) !== origin + path) throw new Error("Unexpected GLTea form");
  const fields = new URLSearchParams();
  const inputs = elements(f, "input").filter(el => attr(el, "disabled") === undefined);
  for (const el of inputs) {
    const key = attr(el, "name");
    if (!key || attr(el, "type")?.toLowerCase() !== "hidden") continue;
    if (fields.has(key) || Object.hasOwn(values, key)) throw new Error("Ambiguous form");
    fields.append(key, attr(el, "value") ?? "");
  }
  for (const [key, value] of Object.entries(values)) {
    const controls = inputs.filter(el => attr(el, "name") === key);
    if (controls.length !== 1 || (key === "password" && attr(controls[0], "type") !== "password")) {
      throw new Error("Missing GLTea control");
    }
    fields.set(key, value);
  }
  return fields;
}

async function html(response: Response) {
  if (!response.ok || !response.headers.get("content-type")?.toLowerCase().includes("text/html") ||
      !response.body) throw new Error("GLTea unavailable");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let html = "";
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("Oversized GLTea page");
    }
    html += decoder.decode(value, {stream:true});
  }
  if (!size) throw new Error("Empty GLTea page");
  return parse(html + decoder.decode());
}

export async function collectKumudu(credentials: {username: string; password: string}, now: number,
    signal: AbortSignal, request: typeof fetch = fetch) {
  if (!credentials.username || !credentials.password) throw new Error("Missing GLTea credentials");
  const jar = new CookieJar();
  const page = async (path: string, body?: URLSearchParams): Promise<Page> => {
    let url = checkedUrl(origin, path);
    for (let n = 0; n < 4; n++) {
      const headers = new Headers({Accept: "text/html", "Cache-Control": "no-cache"});
      const cookie = await jar.getCookieString(url);
      if (cookie) headers.set("Cookie", cookie);
      const response = await request(url, { method: body ? "POST" : "GET", body, headers, redirect: "manual", signal });
      for (const value of response.headers.getSetCookie()) await jar.setCookie(value, url);
      if ([301,302,303].includes(response.status)) {
        await response.body?.cancel();
        const location = response.headers.get("location");
        if (!location) throw new Error("Missing redirect destination");
        url = checkedUrl(url, location);
        body = undefined;
        continue;
      }
      return { document: await html(response), url };
    }
    throw new Error("Excessive GLTea redirects");
  };
  let login = await page("/");
  if (!elements(login.document,"form").some(el => attr(el,"id") === "log")) {
    const frames = elements(login.document,"iframe").filter(el => attr(el,"src") &&
      checkedUrl(login.url,attr(el,"src")!) === origin + "/login.php");
    if (frames.length !== 1) throw new Error("Unrecognized login page");
    login = await page("/login.php");
  }
  let home = await page("/welcome.php", form(login,"log","/welcome.php",credentials));
  if (!elements(home.document,"form").some(el => attr(el,"name") === "kumudu")) {
    const linked = ["a","iframe"].some(tag => elements(home.document,tag).some(el =>
      ["home.php","/home.php"].includes(attr(el,tag === "a" ? "href" : "src") ?? "")));
    const refresh = elements(home.document,"meta").some(el => /^\s*\d+\s*;\s*url\s*=\s*home\.php\s*$/i.test(attr(el,"content") ?? ""));
    const scripts = elements(home.document,"script").filter(el => !attr(el,"src"));
    const redirect = scripts.length === 1 &&
      /^\s*home\(\)\s*;?\s*$/.test(attr(elements(home.document,"body")[0],"onload") ?? "") &&
      /^\s*function home\(\)\s*\{\s*window\.location\.href="home\.php"\s*\}\s*function \w+\(\)\s*\{\s*window\.location\.href="login\.php"\s*\}\s*$/.test(text(scripts[0]));
    if (!linked && !refresh && !redirect) throw new Error("GLTea login failed");
    home = await page("/home.php");
  }
  if (!text(home.document).includes(factory) && !elements(home.document,"input").some(el => attr(el,"value") === factory)) {
    throw new Error("Unexpected GLTea factory");
  }
  const detail = await page("/kumudu.php",form(home,"kumudu","/kumudu.php",{}));
  const description = text(detail.document);
  if (!description.includes(factory) || !/Dryer\s*[12]\s*:?\s*[\d.]+\s*[o°º]?\s*F\b/i.test(description)) {
    throw new Error("GLTea factory or temperature unit mismatch");
  }
  const summary = await page("/qviewallktf.php",form(detail,"summary","/qviewallktf.php",{}));
  const history = await page("/qviewallktf.php",form(summary,"hsty","/qviewallktf.php",{fdate:shiftStart(now)}));
  return readHistory(history.document,now);
}
