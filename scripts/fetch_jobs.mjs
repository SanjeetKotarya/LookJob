import { readFile, writeFile, mkdir } from "node:fs/promises";

const companies = JSON.parse(await readFile(new URL("../companies.json", import.meta.url), "utf8"));
const sourceFailures = [];
const jobs = [];
const relevantCompanies = new Set();

function text(value) {
  return value == null ? "" : String(value);
}

function normalizeLocation(value) {
  return text(value).replace(/\s+/g, " ").trim() || "not stated";
}

function normalizeJobType(value) {
  const raw = text(value).replace(/\s+/g, " ").trim();
  if (!raw) return "not stated";
  const compact = raw.toLowerCase().replace(/[^a-z]/g, "");
  if (compact.includes("intern")) return "Internship";
  if (compact.includes("parttime")) return "Part-time";
  if (compact.includes("temporary")) return "Temporary";
  if (compact.includes("contract")) return "Contract";
  if (compact.includes("fulltime")) return "Full-time";
  return "not stated";
}

function isRelevant(location) {
  const value = location.replace(/\s+/g, " ").trim();
  if (/\bindia\b/i.test(value)) return true;
  if (!/\b(remote|anywhere|worldwide|global)\b/i.test(value)) return false;
  const restricted = /\b(usa?|united states|u\.s\.|canada|australia|singapore|europe|emea|apac|uk|united kingdom|americas?|latam|costa rica|brazil|mexico|argentina|japan|china|korea|new zealand|south africa)\b/i;
  return !restricted.test(value);
}

function normalizeGreenhouse(company, job) {
  const location = normalizeLocation(job.location?.name);
  if (!isRelevant(location)) return null;
  const jobType = job.metadata?.find((item) => /employment|job type/i.test(text(item.name)))?.value;
  return {
    id: `greenhouse:${company.boardId}:${job.id}`,
    company: company.name,
    hiringSystem: company.hiringSystem,
    boardId: company.boardId,
    title: text(job.title) || "not stated",
    location,
    jobType: normalizeJobType(jobType),
    datePosted: job.updated_at || job.created_at || null,
    applyUrl: text(job.absolute_url),
    description: text(job.content),
  };
}

function normalizeLever(company, job) {
  const location = normalizeLocation(job.categories?.location);
  if (!isRelevant(location)) return null;
  return {
    id: `lever:${company.boardId}:${job.id || job.text}`,
    company: company.name,
    hiringSystem: company.hiringSystem,
    boardId: company.boardId,
    title: text(job.text) || "not stated",
    location,
    jobType: normalizeJobType(job.categories?.commitment),
    datePosted: job.createdAt || null,
    applyUrl: text(job.hostedUrl),
    description: text(job.description),
  };
}

function normalizeAshby(company, job) {
  const location = normalizeLocation(job.location);
  if (!isRelevant(location)) return null;
  return {
    id: `ashby:${company.boardId}:${job.id}`,
    company: company.name,
    hiringSystem: company.hiringSystem,
    boardId: company.boardId,
    title: text(job.title) || "not stated",
    location,
    jobType: normalizeJobType(job.employmentType),
    datePosted: job.publishedAt || job.createdAt || null,
    applyUrl: text(job.jobUrl),
    description: text(job.descriptionHtml),
  };
}

async function fetchJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

for (const company of companies) {
  try {
    let normalized;
    if (company.hiringSystem === "greenhouse") {
      const data = await fetchJson(`https://boards-api.greenhouse.io/v1/boards/${company.boardId}/jobs?content=true`);
      normalized = (data.jobs || []).map((job) => normalizeGreenhouse(company, job)).filter(Boolean);
    } else if (company.hiringSystem === "lever") {
      const data = await fetchJson(`https://api.lever.co/v0/postings/${company.boardId}?mode=json`);
      normalized = (data || [])
        .filter((job) => job.hidden !== true)
        .map((job) => normalizeLever(company, job))
        .filter(Boolean);
    } else if (company.hiringSystem === "ashby") {
      const data = await fetchJson(`https://api.ashbyhq.com/posting-api/job-board/${company.boardId}`);
      normalized = (data.jobs || [])
        .filter((job) => job.isListed !== false)
        .map((job) => normalizeAshby(company, job))
        .filter(Boolean);
    } else {
      throw new Error(`Unsupported hiring system: ${company.hiringSystem}`);
    }

    if (normalized.length) relevantCompanies.add(company.name);
    jobs.push(...normalized);
  } catch (error) {
    sourceFailures.push({
      company: company.name,
      hiringSystem: company.hiringSystem,
      boardId: company.boardId,
      error: error.message,
    });
  }
}

const uniqueJobs = [...new Map(jobs.map((job) => [job.id, job])).values()]
  .sort((a, b) => (b.datePosted || "").localeCompare(a.datePosted || ""));

await mkdir(new URL("../data/", import.meta.url), { recursive: true });
await writeFile(
  new URL("../data/jobs.json", import.meta.url),
  `${JSON.stringify({
    updatedAt: new Date().toISOString(),
    relevantCompanyCount: relevantCompanies.size,
    sourceFailureCount: sourceFailures.length,
    sourceFailures,
    jobs: uniqueJobs,
  }, null, 2)}\n`,
);

console.log(`Relevant companies: ${relevantCompanies.size}`);
console.log(`Relevant jobs: ${uniqueJobs.length}`);
console.log(`Source failures: ${sourceFailures.length}`);
