import fs from "node:fs";
import path from "node:path";

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}

const root = path.join(import.meta.dirname, "..");
copyDir(path.join(root, "src", "database", "migrations"), path.join(root, "dist", "database", "migrations"));
copyDir(path.join(root, "src", "dashboard", "views"), path.join(root, "dist", "dashboard", "views"));
copyDir(path.join(root, "src", "dashboard", "public"), path.join(root, "dist", "dashboard", "public"));

console.log("[build] copied migrations, views and public assets into dist/");
