import { join } from "node:path";
import { afterEach } from "node:test";
import { inSequence } from "../../src/shared/async";

type Handler = (event: any) => unknown;

/** Minimal DOM element, just enough for the dashboard scripts. */
export class FakeElement {
  dataset: Record<string, string> = {};
  children: FakeElement[] = [];
  listeners: Record<string, Handler[]> = {};
  textContent = "";
  innerHTML = "";
  className = "";
  value = "";
  checked = false;
  removed = false;
  parent: FakeElement | null = null;
  queries: Record<string, FakeElement | FakeElement[]> = {};
  [key: string]: any;

  constructor(public tag = "div") {}

  addEventListener(type: string, fn: Handler): void {
    const handlers = this.listeners[type] ?? [];
    handlers.push(fn);
    this.listeners[type] = handlers;
  }
  appendChild(child: FakeElement): FakeElement {
    child.parent = this;
    this.children.push(child);
    return child;
  }
  remove(): void {
    this.removed = true;
  }
  closest(): FakeElement | null {
    return this.parent;
  }
  querySelector(selector: string): FakeElement | null {
    return (this.queries[selector] as FakeElement) ?? null;
  }
  querySelectorAll(selector: string): FakeElement[] {
    return (this.queries[selector] as FakeElement[]) ?? [];
  }
  async fire(type: string, event: any = { preventDefault() {}, target: this }): Promise<void> {
    await inSequence(this.listeners[type] ?? [], async (fn) => fn(event));
  }
}

export interface FakeFetchCall {
  url: string;
  options: any;
}

export interface FakeResponse {
  ok: boolean;
  json?: unknown;
  text?: string;
  jsonThrows?: boolean;
}

export interface Page {
  document: FakeElement & { body: FakeElement; byId: Record<string, FakeElement>; all: Record<string, FakeElement[]> };
  window: Record<string, any>;
  calls: FakeFetchCall[];
  alerts: string[];
  logged: unknown[];
  timers: Array<() => void>;
  run(file: string): void;
  load(): Promise<void>;
}

const restoreFns: Array<() => void> = [];

function setGlobal(name: string, value: unknown): void {
  const g = globalThis as Record<string, unknown>;
  const had = Object.prototype.hasOwnProperty.call(g, name);
  const previous = g[name];
  g[name] = value;
  restoreFns.push(() => {
    if (had) g[name] = previous;
    else delete g[name];
  });
}

afterEach(() => {
  while (restoreFns.length) restoreFns.pop()!();
});

/** Builds a fake browser environment with a fake document/fetch and runs scripts from src/dashboard/public/js inside it. */
export function createPage(responses: FakeResponse[]): Page {
  const calls: FakeFetchCall[] = [];
  const alerts: string[] = [];
  const logged: unknown[] = [];
  const timers: Array<() => void> = [];
  const document = new FakeElement("document") as Page["document"];
  document.body = new FakeElement("body");
  document.byId = {};
  document.all = {};
  document.getElementById = (id: string) => document.byId[id] ?? null;
  document.querySelectorAll = (selector: string) => document.all[selector] ?? [];
  document.createElement = (tag: string) => new FakeElement(tag);
  const window: Record<string, any> = { location: { href: "" } };
  let next = 0;
  const fetchFake = async (url: string, options: any) => {
    calls.push({ url, options });
    const r = responses[Math.min(next++, responses.length - 1)];
    return {
      ok: r.ok,
      json: async () => {
        if (r.jsonThrows) throw new Error("bad json");
        return r.json;
      },
      text: async () => r.text ?? "",
    };
  };
  const overrides: Record<string, unknown> = {
    document,
    window,
    fetch: fetchFake,
    alert: (m: string) => alerts.push(m),
    setTimeout: (fn: () => void) => timers.push(fn),
    FormData: class {
      constructor(private form: any) {}
      forEach(cb: (v: string, k: string) => void) {
        for (const [k, v] of Object.entries(this.form.formData ?? {})) cb(v as string, k);
      }
    },
  };
  for (const [name, value] of Object.entries(overrides)) setGlobal(name, value);
  const realConsoleError = console.error;
  console.error = (e: unknown) => {
    logged.push(e);
  };
  restoreFns.push(() => {
    console.error = realConsoleError;
  });
  return {
    document,
    window,
    calls,
    alerts,
    logged,
    timers,
    run(file) {
      const path = join(process.cwd(), "src/dashboard/public/js", file);
      // Browser scripts are plain scripts: run them by requiring a fresh copy.
      delete require.cache[path];
      require(path);
      // They share one global scope in the browser: expose apiFetch to later scripts.
      if (window.apiFetch) setGlobal("apiFetch", window.apiFetch);
    },
    load: () => document.fire("DOMContentLoaded"),
  };
}
