import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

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
    (this.listeners[type] ??= []).push(fn);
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
    for (const fn of this.listeners[type] ?? []) await fn(event);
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

/** Builds a sandbox with a fake document/fetch and runs scripts from src/dashboard/public/js inside it. */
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
  const context = vm.createContext({
    document,
    window,
    fetch: fetchFake,
    alert: (m: string) => alerts.push(m),
    console: { error: (e: unknown) => logged.push(e) },
    setTimeout: (fn: () => void) => timers.push(fn),
    FormData: class {
      constructor(private form: any) {}
      forEach(cb: (v: string, k: string) => void) {
        for (const [k, v] of Object.entries(this.form.formData ?? {})) cb(v as string, k);
      }
    },
    JSON,
    String,
    Error,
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
      vm.runInContext(readFileSync(path, "utf8"), context, { filename: path });
      // Browser scripts share one global scope: expose apiFetch to later scripts.
      if (window.apiFetch) (context as any).apiFetch = window.apiFetch;
    },
    load: () => document.fire("DOMContentLoaded"),
  };
}
