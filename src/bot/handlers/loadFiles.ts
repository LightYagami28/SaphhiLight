import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** Recursively collects every .ts/.js module file under `dir` (skipping .d.ts). */
export function collectModuleFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectModuleFiles(full));
    } else if (/\.(ts|js)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      files.push(full);
    }
  }
  return files;
}
