import test from "node:test";
import assert from "node:assert/strict";
import { FakeElement, FakeResponse, createPage } from "./helpers/browserFakes";

const flush = () => new Promise((resolve) => setImmediate(resolve));

function pageWith(responses: FakeResponse[]) {
  const page = createPage(responses);
  page.run("api.js");
  page.document.body.dataset.guildId = "g1";
  return page;
}

test("apiFetch sends the CSRF token and parses JSON", async () => {
  const page = createPage([{ ok: true, text: '{"a":1}' }, { ok: true, text: "" }]);
  page.document.body.dataset.csrfToken = "tok";
  page.run("api.js");
  const result = await page.window.apiFetch("/x", { method: "POST", headers: { Extra: "1" } });
  assert.deepEqual(result, { a: 1 });
  assert.equal(page.calls[0].options.headers["X-CSRF-Token"], "tok");
  assert.equal(page.calls[0].options.headers.Extra, "1");
  assert.equal(page.calls[0].options.credentials, "same-origin");
  assert.equal(await page.window.apiFetch("/y"), null);
});

test("apiFetch uses an empty token when none is set", async () => {
  const page = createPage([{ ok: true, text: "" }]);
  page.run("api.js");
  await page.window.apiFetch("/x");
  assert.equal(page.calls[0].options.headers["X-CSRF-Token"], "");
});

test("apiFetch throws the server error, or a generic one", async () => {
  const page = createPage([{ ok: false, json: { error: "Nope" } }, { ok: false, json: {} }, { ok: false, jsonThrows: true }]);
  page.run("api.js");
  await assert.rejects(page.window.apiFetch("/x"), /Nope/);
  await assert.rejects(page.window.apiFetch("/x"), /Request failed/);
  await assert.rejects(page.window.apiFetch("/x"), /Request failed/);
});

test("general form saves and reports errors", async () => {
  const page = pageWith([{ ok: true, text: "" }, { ok: false, json: { error: "Bad" } }]);
  const form = Object.assign(new FakeElement("form"), {
    dateFormat: { value: "d" },
    durationLanguage: { value: "en" },
    deleteDataOnKick: { checked: true },
  });
  const status = new FakeElement();
  page.document.byId["general-form"] = form;
  page.document.byId.status = status;
  page.run("general.js");
  await page.load();
  await form.fire("submit");
  assert.equal(status.textContent, "Saved.");
  assert.deepEqual(JSON.parse(page.calls[0].options.body), { dateFormat: "d", durationLanguage: "en", deleteDataOnKick: true });
  assert.equal(page.calls[0].url, "/api/guilds/g1/general");
  await form.fire("submit");
  assert.equal(status.textContent, "Error: Bad");
});

function moderationPage(responses: FakeResponse[]) {
  const page = pageWith(responses);
  const flag = (checked: boolean) => ({ checked });
  const form = Object.assign(new FakeElement("form"), {
    dmOnPunish: flag(true),
    dmOnUnpunish: flag(false),
    mandatoryReason: flag(true),
    useDiscordTimeout: flag(false),
  });
  const status = new FakeElement();
  const cases = new FakeElement();
  page.document.byId["mod-form"] = form;
  page.document.byId.status = status;
  page.document.byId.cases = cases;
  page.run("moderation.js");
  return { page, form, status, cases };
}

test("moderation page lists cases and saves settings", async () => {
  const list = [{ caseNumber: 1, type: "warn", userId: null, reason: null }, { caseNumber: 2, type: "ban", userId: "v", reason: "spam" }];
  const { page, form, status, cases } = moderationPage([
    { ok: true, text: JSON.stringify(list) },
    { ok: true, text: "" },
    { ok: false, json: { error: "Bad" } },
  ]);
  await page.load();
  await flush();
  const tbody = cases.children[0].children[1];
  assert.equal(tbody.children.length, 2);
  assert.equal(tbody.children[0].children[3].textContent, "");
  assert.equal(tbody.children[1].children[3].textContent, "spam");

  await form.fire("submit");
  assert.equal(status.textContent, "Saved.");
  assert.deepEqual(JSON.parse(page.calls[1].options.body), {
    dmOnPunish: true,
    dmOnUnpunish: false,
    mandatoryReason: true,
    useDiscordTimeout: false,
  });
  await form.fire("submit");
  assert.equal(status.textContent, "Error: Bad");
});

test("moderation page shows an empty message and logs fetch errors", async () => {
  const empty = moderationPage([{ ok: true, text: "[]" }]);
  await empty.page.load();
  await flush();
  assert.equal(empty.cases.textContent, "No cases yet.");

  const failing = moderationPage([{ ok: false, json: { error: "x" } }]);
  await failing.page.load();
  await flush();
  assert.equal(failing.page.logged.length, 1);
});

test("logging rows save and reset the button label", async () => {
  const page = pageWith([{ ok: true, text: "" }, { ok: false, json: { error: "x" } }]);
  const make = () => {
    const btn = new FakeElement("button");
    const row = new FakeElement("tr");
    row.dataset.category = "message";
    row.queries[".channel-select"] = Object.assign(new FakeElement(), { value: "c1" });
    row.queries[".enabled-check"] = Object.assign(new FakeElement(), { checked: true });
    row.appendChild(btn);
    return btn;
  };
  const ok = make();
  const bad = make();
  page.document.all[".save-row"] = [ok, bad];
  page.run("logging.js");
  await page.load();
  await ok.fire("click");
  assert.equal(ok.textContent, "Saved");
  assert.equal(page.calls[0].url, "/api/guilds/g1/logging/message");
  assert.deepEqual(JSON.parse(page.calls[0].options.body), { channelId: "c1", enabled: true });
  await bad.fire("click");
  assert.equal(bad.textContent, "Error");
  assert.equal(page.logged.length, 1);
  page.timers.forEach((t) => t());
  assert.equal(ok.textContent, "Save");
});

test("appeal buttons resolve a submission and remove the row", async () => {
  const page = pageWith([{ ok: true, text: "" }, { ok: false, json: { error: "Boom" } }]);
  const make = (status: string) => {
    const btn = new FakeElement("button");
    btn.dataset.status = status;
    const row = new FakeElement("tr");
    row.dataset.id = "7";
    row.appendChild(btn);
    return { btn, row };
  };
  const a = make("accepted");
  const b = make("rejected");
  page.document.all[".resolve-btn"] = [a.btn, b.btn];
  page.run("appeals.js");
  await page.load();
  await a.btn.fire("click");
  assert.equal(a.row.removed, true);
  assert.equal(page.calls[0].url, "/api/guilds/g1/appeals/submissions/7/resolve");
  await b.btn.fire("click");
  assert.equal(b.row.removed, false);
  assert.deepEqual(page.alerts, ["Error: Boom"]);
});

test("branding checkout redirects or reports the error", async () => {
  const page = pageWith([{ ok: true, text: '{"url":"https://pay"}' }, { ok: false, json: { error: "No" } }]);
  const status = new FakeElement();
  page.document.byId.status = status;
  const btn = new FakeElement("button");
  btn.dataset.tier = "pro";
  btn.dataset.period = "month";
  page.document.all[".checkout-btn"] = [btn];
  page.run("branding.js");
  await page.load();
  await btn.fire("click");
  assert.equal(page.window.location.href, "https://pay");
  assert.deepEqual(JSON.parse(page.calls[0].options.body), { tier: "pro", period: "month" });
  await btn.fire("click");
  assert.equal(status.textContent, "Error: No");
});

function modulePage(supportsToggle: boolean, responses: FakeResponse[]) {
  const page = pageWith(responses);
  page.document.body.dataset.module = "automod";
  page.document.body.dataset.supportsToggle = String(supportsToggle);
  const table = new FakeElement("table");
  table.dataset.columns = JSON.stringify(["name", "missing"]);
  const tbody = new FakeElement("tbody");
  table.queries.tbody = tbody;
  page.document.byId["items-table"] = table;
  const form = new FakeElement("form");
  form.queries['input[type="checkbox"]'] = [Object.assign(new FakeElement("input"), { name: "flag", checked: true })];
  form.formData = { name: "x" };
  form.reset = () => {
    form.wasReset = true;
  };
  const status = new FakeElement();
  page.document.byId["create-form"] = form;
  page.document.byId["create-status"] = status;
  page.run("module.js");
  return { page, tbody, form, status };
}

test("module page renders rows, toggles, deletes and creates", async () => {
  const items = JSON.stringify([{ id: 1, name: "a", enabled: "Yes" }, { id: 2, name: "b", enabled: "No" }]);
  const { page, tbody, form, status } = modulePage(true, [
    { ok: true, text: items },
    { ok: true, text: "" },
    { ok: true, text: items },
    { ok: true, text: "" },
    { ok: true, text: items },
    { ok: true, text: "" },
    { ok: true, text: items },
    { ok: false, json: { error: "Invalid" } },
  ]);
  await page.load();
  await flush();
  assert.equal(tbody.children.length, 2);
  const row = tbody.children[0];
  assert.equal(row.children[0].textContent, "a");
  assert.equal(row.children[1].textContent, "");
  assert.equal(row.children[2].children[0].textContent, "Disable");
  assert.equal(tbody.children[1].children[2].children[0].textContent, "Enable");

  await row.children[2].children[0].fire("click");
  assert.deepEqual(JSON.parse(page.calls[1].options.body), { enabled: false });
  await tbody.children[0].children[2].children[1].fire("click");
  assert.equal(page.calls[3].options.method, "DELETE");

  await form.fire("submit");
  assert.equal(status.textContent, "Created.");
  assert.deepEqual(JSON.parse(page.calls[5].options.body), { name: "x", flag: true });
  assert.equal(form.wasReset, true);
  await form.fire("submit");
  assert.equal(status.textContent, "Error: Invalid");
});

test("module page without toggle shows only delete, and load errors are logged", async () => {
  const ok = modulePage(false, [{ ok: true, text: JSON.stringify([{ id: 1, name: "a" }]) }]);
  await ok.page.load();
  await flush();
  assert.equal(ok.tbody.children[0].children[2].children.length, 1);

  const bad = modulePage(false, [{ ok: false, json: { error: "x" } }]);
  await bad.page.load();
  await flush();
  assert.equal(bad.page.logged.length, 1);
});
