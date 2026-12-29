import { SKILL_TERMS } from "./resume-parser.js";

const WEIGHTS = { skills: 45, title: 25, experience: 20, location: 10 };
const STOP_WORDS = new Set(["and", "or", "the", "a", "an", "of", "to", "for", "in", "with", "at", "on", "by", "senior", "junior", "staff", "principal", "lead", "i", "ii", "iii"]);

export function safeJobDescription(value) {
  let plain = String(value ?? "");
  const entities = { amp: "&", apos: "'", gt: ">", lt: "<", nbsp: " ", quot: '"', mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", bull: "•" };
  for (let pass = 0; pass < 3; pass += 1) {
    plain = plain.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, key) => {
      if (key[0] === "#") {
        const number = key[1].toLowerCase() === "x" ? Number.parseInt(key.slice(2), 16) : Number.parseInt(key.slice(1), 10);
        return Number.isInteger(number) && number >= 0 && number <= 0x10ffff ? String.fromCodePoint(number) : entity;
      }
      return entities[key.toLowerCase()] ?? entity;
    });
  }
  return plain.replace(/<\/?(?:script|style)[^>]*>[\s\S]*?<\/(?:script|style)>/gi, " ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function inferWorkMode(job, description) {
  const location = String(job.location ?? "").toLowerCase();
  if (/\bremote\b/.test(location)) return "Remote";
  if (/\bhybrid\b/.test(location)) return "Hybrid";
  if (/\b(on[ -]?site|in[ -]?office)\b/.test(location)) return "Onsite";
  if (/\b(?:work|working|role|position) is remote\b|\bfully remote\b|\bremote position\b/.test(description)) return "Remote";
  if (/\bhybrid (?:work|working|role|position|model|schedule)\b|\bwork in a hybrid\b/.test(description)) return "Hybrid";
  if (/\b(?:onsite|on-site|in-office|in office) (?:role|position|work|schedule)\b/.test(description)) return "Onsite";
  return "not stated";
}

function hasPhrase(text, phrase) {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, "iu").test(text);
}

function terms(value) {
  return new Set(String(value ?? "").toLowerCase().match(/[\p{L}\p{N}+#.]+/gu)?.filter((word) => word.length > 1 && !STOP_WORDS.has(word)) ?? []);
}

function canonicalTitleTerms(value) {
  const equivalents = { analytics: "analyst", design: "designer", engineering: "engineer" };
  return String(value ?? "").toLowerCase().match(/[\p{L}\p{N}+#]+/gu)?.map((word) => equivalents[word] ?? word) ?? [];
}

function findJobSkills(text) {
  const found = SKILL_TERMS.filter((skill) => hasPhrase(text, skill));
  return found.filter((skill) => !found.some((other) => other !== skill && other.toLowerCase().startsWith(`${skill.toLowerCase()}.`)));
}

function resumeHasSkill(profileSkills, jobSkill) {
  return profileSkills.some((profileSkill) => hasPhrase(profileSkill, jobSkill) || hasPhrase(jobSkill, profileSkill));
}

function requiredYears(text) {
  const minimum = [...text.matchAll(/\b(?:minimum(?: of)?|at least)\s+(\d{1,2})\s*\+?\s+years?\b/ig)].map((match) => Number(match[1]));
  if (minimum.length) return Math.min(...minimum);
  const ranges = [...text.matchAll(/\b(\d{1,2})\s*(?:-|to)\s*\d{1,2}\s+years?\s+(?:of\s+)?experience\b/ig)].map((match) => Number(match[1]));
  if (ranges.length) return Math.min(...ranges);
  const explicit = text.match(/\b(\d{1,2})\s*\+\s+years?\s+(?:of\s+)?(?:relevant\s+)?experience\b/i)
    ?? text.match(/\b(\d{1,2})\s+years?\s+(?:of\s+)?(?:relevant\s+)?experience\b/i);
  return explicit ? Number(explicit[1]) : null;
}

function locationScore(candidateLocation, jobLocation) {
  const candidate = candidateLocation.trim().toLowerCase();
  const job = jobLocation.trim().toLowerCase();
  if (!job || job === "not stated") return null;
  if (!candidate) return /\bindia\b|\b(remote|anywhere|worldwide|global)\b/.test(job) ? 1 : null;
  if (hasPhrase(job, candidate)) return 1;
  const candidateIsIndia = /\bindia\b/.test(candidate) || /\b(bengaluru|bangalore|mumbai|delhi|hyderabad|pune|chennai|kolkata|noida|gurugram|gurgaon)\b/.test(candidate);
  if (candidateIsIndia && /\bindia\b/.test(job)) return 1;
  if (/\b(remote|anywhere|worldwide|global)\b/.test(job)) return 1;
  return 0;
}

function titleScore(profileTitles, jobTitle) {
  if (!profileTitles.length || !jobTitle.trim()) return null;
  const jobTitleTerms = canonicalTitleTerms(jobTitle);
  const jobTerms = new Set(jobTitleTerms.filter((word) => !STOP_WORDS.has(word)));
  if (!jobTerms.size) return null;
  let best = 0;
  for (const title of profileTitles) {
    const canonicalTerms = canonicalTitleTerms(title);
    const titleTerms = new Set(canonicalTerms.filter((word) => word.length > 1 && !STOP_WORDS.has(word)));
    if (!titleTerms.size) continue;
    const exactPhrase = canonicalTerms.length <= jobTitleTerms.length
      && jobTitleTerms.some((_, index) => canonicalTerms.every((term, offset) => term === jobTitleTerms[index + offset]));
    if (exactPhrase) return 1;
    const overlap = [...titleTerms].filter((term) => jobTerms.has(term)).length;
    best = Math.max(best, overlap / titleTerms.size * 0.5);
  }
  return best;
}

export function scoreJob(job, profile) {
  const description = safeJobDescription(job.description);
  const searchableText = `${job.title ?? ""} ${description}`;
  const profileSkills = String(profile.skills ?? "").split(",").map((skill) => skill.trim()).filter(Boolean);
  const jobSkills = findJobSkills(searchableText);
  const matchedSkills = jobSkills.filter((skill) => resumeHasSkill(profileSkills, skill));
  const missingSkills = jobSkills.filter((skill) => !resumeHasSkill(profileSkills, skill));
  const userYears = profile.experience === "" || profile.experience == null ? null : Number(profile.experience);
  const neededYears = requiredYears(description);
  const locScore = locationScore(profile.location ?? "India", job.location ?? "");
  const workMode = inferWorkMode(job, description);

  const components = [];
  if (profileSkills.length && jobSkills.length) components.push({ name: "skills", score: matchedSkills.length / jobSkills.length, weight: WEIGHTS.skills });
  const title = titleScore(String(profile.titles ?? "").split(",").map((item) => item.trim()).filter(Boolean), String(job.title ?? ""));
  if (title !== null) components.push({ name: "title", score: title, weight: WEIGHTS.title });
  if (userYears !== null && neededYears !== null) components.push({ name: "experience", score: Math.min(1, userYears / Math.max(neededYears, 1)), weight: WEIGHTS.experience });
  if (locScore !== null) components.push({ name: "location", score: locScore, weight: WEIGHTS.location });

  const totalWeight = components.reduce((sum, item) => sum + item.weight, 0);
  const score = totalWeight ? Math.round(100 * components.reduce((sum, item) => sum + item.score * item.weight, 0) / totalWeight) : 0;
  return {
    id: job.id,
    company: job.company,
    hiringSystem: job.hiringSystem,
    boardId: job.boardId,
    title: job.title,
    location: job.location,
    jobType: job.jobType ?? "not stated",
    datePosted: job.datePosted,
    applyUrl: job.applyUrl,
    workMode,
    score,
    matchedSkills,
    missingSkills,
    jobSkills,
    requiredYears: neededYears,
    experienceGap: userYears !== null && neededYears !== null ? Math.max(0, neededYears - userYears) : null,
    components,
    scoreExplanation: totalWeight
      ? "Available signals: " + components.map((item) => `${item.name} ${Math.round(item.score * 100)}%`).join(" · ")
      : "Not enough stated information to score this role.",
  };
}

export function sortMatches(jobs, profile) {
  return jobs.map((job) => scoreJob(job, profile)).sort((a, b) => b.score - a.score || a.company.localeCompare(b.company) || a.title.localeCompare(b.title));
}
