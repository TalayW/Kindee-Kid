"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const root = path.join(__dirname, "..");
const files = fs.readdirSync(root).filter((file) => file.endsWith(".js"));
for (const dir of ["api", "tests", "scripts"]) {
  for (const file of fs.readdirSync(path.join(root, dir))) {
    if (/\.(c?js)$/.test(file)) files.push(path.join(dir, file));
  }
}
for (const file of files) execFileSync(process.execPath, ["--check", path.join(root, file)]);
for (const file of ["package.json", "config.js", "manifest.webmanifest", "vercel.json"]) {
  if (file.endsWith(".json") || file.endsWith(".webmanifest")) JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
}
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
for (const match of html.matchAll(/(?:src|href)="([^"?#]+\.(?:js|css|svg|webmanifest))(?:[?#][^"]*)?"/g)) {
  if (/^https?:/.test(match[1])) continue;
  if (!fs.existsSync(path.join(root, match[1]))) throw new Error("Missing asset: " + match[1]);
}
console.log(`Syntax and app assets verified (${files.length} JavaScript files).`);
