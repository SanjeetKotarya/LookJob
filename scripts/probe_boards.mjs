import { readFile } from "node:fs/promises";

const companies = JSON.parse(await readFile(new URL("../companies.json", import.meta.url), "utf8"));
const concurrency = 8;
const results = [];
let nextIndex = 0;

function boardUrl(company) {
  if (company.hiringSystem === "greenhouse") {
    return `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(company.boardId)}/jobs`;
  }
  if (company.hiringSystem === "lever") {
    return `https://api.lever.co/v0/postings/${encodeURIComponent(company.boardId)}?mode=json`;
  }
  if (company.hiringSystem === "ashby") {
    return `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(company.boardId)}`;
  }
  throw new Error(`Unsupported hiring system: ${company.hiringSystem}`);
}

function getJobs(company, data) {
  if (company.hiringSystem === "lever") return data;
  return data.jobs;
}

function getLocation(company, job) {
  if (company.hiringSystem === "greenhouse") return job.location?.name;
  if (company.hiringSystem === "lever") return job.categories?.location;
  return job.location;
}

function isIndiaOrUnrestrictedRemote(location) {
  const value = String(location ?? "").replace(/\s+/g, " ").trim();
  if (/\bindia\b/i.test(value)) return true;
  if (!/\b(remote|anywhere|worldwide|global)\b/i.test(value)) return false;
  const restricted = /\b(usa?|united states|u\.s\.|canada|australia|singapore|europe|emea|apac|uk|united kingdom|americas?|latam|costa rica|brazil|mexico|argentina|japan|china|korea|new zealand|south africa)\b/i;
  return !restricted.test(value);
}

async function probe(company) {
  try {
    const response = await fetch(boardUrl(company), { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const jobs = getJobs(company, await response.json());
    if (!Array.isArray(jobs)) throw new Error("Unexpected response format");
    const relevantJobs = jobs.filter((job) => isIndiaOrUnrestrictedRemote(getLocation(company, job)));
    return { ...company, openJobs: jobs.length, relevantJobs: relevantJobs.length, verified: relevantJobs.length > 0 };
  } catch (error) {
    return { ...company, openJobs: 0, verified: false, error: error.message };
  }
}

async function worker() {
  while (true) {
    const index = nextIndex++;
    if (index >= companies.length) return;
    results[index] = await probe(companies[index]);
  }
}

await Promise.all(Array.from({ length: Math.min(concurrency, companies.length) }, worker));

const verified = results.filter((company) => company.verified);
const failed = results.filter((company) => company.error);
const empty = results.filter((company) => !company.verified && !company.error);
console.log(`Companies checked: ${companies.length}`);
console.log(`Verified boards with India or unrestricted remote openings: ${verified.length}`);
console.log(`Valid boards with no current openings: ${empty.length}`);
console.log(`Failed or unverifiable boards: ${failed.length}`);
console.log("\nVerified companies:");
for (const company of verified) console.log(`- ${company.name} (${company.hiringSystem}/${company.boardId}): ${company.relevantJobs} relevant / ${company.openJobs} total`);
if (failed.length) {
  console.log("\nFailures:");
  for (const company of failed) console.log(`- ${company.name} (${company.hiringSystem}/${company.boardId}): ${company.error}`);
}
