import { cp, mkdir } from "node:fs/promises";

const siteFiles = [
  "index.html",
  "styles.css",
  "app.js",
  "resume-parser.js",
  "matching.js",
  "matching-worker.js",
  "companies.json",
  "data/jobs.json",
];
const outputDirectory = new URL("../site-dist/", import.meta.url);

await mkdir(outputDirectory, { recursive: true });
await mkdir(new URL("data/", outputDirectory), { recursive: true });
for (const file of siteFiles) {
  await cp(new URL(`../${file}`, import.meta.url), new URL(file, outputDirectory), { recursive: true });
}
console.log(`Prepared ${siteFiles.length} public site files in site-dist/.`);
