import { registerHooks } from "node:module";
import { existsSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../src");
const aliases = { "@shared/": "shared/", "@database/": "database/", "@bot/": "bot/", "@dashboard/": "dashboard/" };

function withExtension(base) {
  for (const candidate of [base, `${base}.ts`, `${base}/index.ts`]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    let base = null;
    const alias = Object.keys(aliases).find((prefix) => specifier.startsWith(prefix));
    if (alias) base = resolve(root, aliases[alias], specifier.slice(alias.length));
    else if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
      base = resolve(dirname(fileURLToPath(context.parentURL)), specifier);
    }
    const file = base && withExtension(base);
    if (file?.endsWith(".ts")) return { url: pathToFileURL(file).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
