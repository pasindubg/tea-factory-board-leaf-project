import { beforeEach, expect, it, vi } from "vitest";
import { directory, manageBusiness } from "./businesses";

const mocks = vi.hoisted(() => ({
  gate: vi.fn(), begin: vi.fn(), db: vi.fn(), sql: vi.fn(),
}));
vi.mock("./session", () => ({ requireOperator: mocks.gate }));
vi.mock("../neon/owner-db", () => ({ ownerDb: mocks.db }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.gate.mockResolvedValue("operator");
  mocks.db.mockReturnValue({ begin: mocks.begin });
  mocks.begin.mockImplementation(work => work(Object.assign(mocks.sql, { json: JSON.stringify })));
});

function form(action: string, values: Record<string,string> = {}) {
  const body = new FormData();
  for (const [key, value] of Object.entries({action, workspace: "estate", owner: "target", ...values}))
    body.set(key, value);
  return body;
}

it("requires a verified operator before reading or writing business data", async () => {
  mocks.gate.mockRejectedValue(new Error("denied"));
  await expect(directory("estate")).rejects.toThrow("denied");
  await expect(manageBusiness(form("rename"))).rejects.toThrow("denied");
  expect(mocks.db).not.toHaveBeenCalled();
});

it.each(["password","username"])("refuses a foreign or inactive owner for %s", async action => {
  mocks.sql.mockResolvedValueOnce([{factory_id:"verified"}]).mockResolvedValueOnce([]);
  await expect(manageBusiness(form(action, {factory_id:"forged"}))).rejects.toThrow("Active owner");
  expect(mocks.sql).toHaveBeenCalledTimes(2);
  const [parts, ...args] = mocks.sql.mock.calls[1];
  expect(args).toEqual(["verified", "target", "operator"]);
  expect(parts.join("?")).toContain("u.role='owner' and u.active");
});

it("rejects mismatched passwords before changing credentials", async () => {
  mocks.sql.mockResolvedValueOnce([{factory_id:"verified"}]).mockResolvedValueOnce([{id:"target"}]);
  await expect(manageBusiness(form("password", {password:"development-only-input",confirm:"other"})))
    .rejects.toThrow("do not match");
  expect(mocks.sql).toHaveBeenCalledTimes(2);
});

it("revokes only the selected owner's sessions and keeps secrets out of audit events", async () => {
  const password = "development-only-input";
  mocks.sql.mockResolvedValueOnce([{factory_id:"verified"}]).mockResolvedValueOnce([{id:"target"}])
    .mockResolvedValueOnce([{id:"credential"}]);
  await manageBusiness(form("password", {password,confirm:password}));
  expect(mocks.sql.mock.calls[3][0].join("?")).toContain("delete from neon_auth.session");
  expect(mocks.sql.mock.calls[3].slice(1)).toEqual(["target"]);
  expect(mocks.sql.mock.calls[4].slice(1)).toEqual(["verified","password","platform/operator",'{"owner":"target"}']);
  expect(JSON.stringify(mocks.sql.mock.calls)).not.toContain(password);
});
