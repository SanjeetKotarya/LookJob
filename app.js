import { extractResumeDetails } from "./resume-parser.js";

const PDFJS_VERSION = "4.10.38";
const PDFJS_URL = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.min.mjs`;
const PDFJS_WORKER_URL = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.worker.min.mjs`;
const fileInput = document.querySelector("#resume-file");
const dropzone = document.querySelector("#dropzone");
const selectedResume = document.querySelector("#selected-resume");
const selectedResumeName = document.querySelector("#selected-resume-name");
const status = document.querySelector("#status");
const detailsPanel = document.querySelector("#details-panel");
const savedNote = document.querySelector("#saved-note");
const resultsSection = document.querySelector("#results-section");
const jobList = document.querySelector("#job-list");
const dataStatus = document.querySelector("#data-status");
const jobDialog = document.querySelector("#job-dialog");
const jobDetailContent = document.querySelector("#job-detail-content");
const filtersForm = document.querySelector("#filters-form");
const resultsWelcome = document.querySelector("#results-welcome");
let allMatches = [];
let reviewedProfile = {};
let scoredLocation = "";
let lastDataMetadata = null;
let loadInvocation = 0;
let scoreWorker = null;
let nextWorkerRequestId = 0;
const workerRequests = new Map();
let locationRescoreTimer = null;
let locationRescoreRequest = 0;
let pendingLocation = null;
let resumeReadInvocation = 0;
let trackedCompanies = [];
let currentMatchPage = 1;
let currentNearPage = 1;
const MATCH_PAGE_SIZE = 12;
const NEAR_PAGE_SIZE = 6;

function getScoreWorker() {
  if (scoreWorker) return scoreWorker;
  scoreWorker = new Worker(new URL("./matching-worker.js?v=title-skills-only-4", import.meta.url), { type: "module" });
  scoreWorker.addEventListener("message", (event) => {
    const request = workerRequests.get(event.data.requestId);
    if (!request) return;
    workerRequests.delete(event.data.requestId);
    if (event.data.error) request.reject(new Error(event.data.error));
    else request.resolve(event.data);
  });
  scoreWorker.addEventListener("error", (event) => {
    const error = new Error(event.message || "The background matcher stopped unexpectedly.");
    for (const request of workerRequests.values()) request.reject(error);
    workerRequests.clear();
    scoreWorker?.terminate();
    scoreWorker = null;
  });
  return scoreWorker;
}

function requestWorkerMessage(action, payload = {}) {
  const requestId = ++nextWorkerRequestId;
  return new Promise((resolve, reject) => {
    workerRequests.set(requestId, { resolve, reject });
    getScoreWorker().postMessage({ requestId, action, ...payload });
  });
}

function requestScores(profile) {
  return requestWorkerMessage("score", { profile });
}

function requestJobDescription(id) {
  return requestWorkerMessage("detail", { id });
}

function showLoading(message) {
  dataStatus.replaceChildren();
  const spinner = element("span", "loading-spinner");
  spinner.setAttribute("aria-hidden", "true");
  dataStatus.append(spinner, element("span", "loading-copy", message));
  dataStatus.className = "data-status data-status-loading";
  dataStatus.hidden = false;
  resultsSection.setAttribute("aria-busy", "true");
}

function showDataStatus(metadata = lastDataMetadata) {
  resultsSection.setAttribute("aria-busy", "false");
  dataStatus.replaceChildren();
  if (metadata?.sourceFailureCount) {
    dataStatus.textContent = `${metadata.sourceFailureCount} job board source${metadata.sourceFailureCount === 1 ? "" : "s"} could not be refreshed. Listings from the other sources are available. Last update: ${displayDate(metadata.updatedAt).replace("Posted or updated ", "")}.`;
    dataStatus.className = "data-status data-status-warning";
  } else {
    dataStatus.textContent = metadata?.updatedAt
      ? `Listings last updated ${displayDate(metadata.updatedAt).replace("Posted or updated ", "")}.`
      : "";
    dataStatus.className = "data-status";
  }
  dataStatus.hidden = !dataStatus.textContent;
}

function setStatus(message, kind = "info") {
  status.textContent = message;
  status.className = `status status-${kind}`;
  status.hidden = false;
}

function setField(name, value) {
  const field = document.querySelector(`[name="${name}"]`);
  field.value = Array.isArray(value) ? value.join(", ") : value;
}

async function readPdf(file) {
  const pdfjs = await import(PDFJS_URL);
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data: bytes }).promise;
  const pages = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const rows = new Map();
    for (const item of content.items) {
      if (!item.str?.trim()) continue;
      const y = Math.round(item.transform[5] / 3) * 3;
      const row = rows.get(y) ?? [];
      row.push({ x: item.transform[4], text: item.str });
      rows.set(y, row);
    }
    const pageLines = [...rows.entries()]
      .sort(([a], [b]) => b - a)
      .map(([, row]) => row.sort((a, b) => a.x - b.x).map((item) => item.text).join(" "));
    pages.push(pageLines.join("\n"));
  }
  return pages.join("\n\n");
}

async function readDocx(file) {
  if (!window.mammoth) throw new Error("The DOCX parser did not load. Check your connection and try again.");
  const arrayBuffer = await file.arrayBuffer();
  const result = await window.mammoth.extractRawText({ arrayBuffer });
  return result.value;
}

async function handleFile(file) {
  if (!file) return;
  const invocation = ++resumeReadInvocation;
  savedNote.hidden = true;
  const extension = file.name.toLowerCase().split(".").pop();
  if (extension !== "pdf" && extension !== "docx") {
    setStatus("Choose a PDF or DOCX file to continue.", "error");
    return;
  }
  selectedResumeName.textContent = file.name;
  selectedResume.querySelector(".selected-file-icon").textContent = extension.toUpperCase();
  selectedResume.hidden = false;
  dropzone.hidden = true;
  for (const name of ["skills", "titles", "experience", "education", "location"]) setField(name, "");
  setStatus(`Reading ${file.name} in this browser…`);
  try {
    const text = extension === "pdf" ? await readPdf(file) : await readDocx(file);
    if (invocation !== resumeReadInvocation) return;
    if (text.replace(/\s/g, "").length < 20) {
      setStatus("We couldn’t read text from this file. It may be a scanned PDF or an empty document. Try a text based PDF or DOCX, or enter details manually below.", "error");
      for (const name of ["skills", "titles", "experience", "education", "location"]) setField(name, "");
      detailsPanel.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const details = extractResumeDetails(text);
    setField("skills", details.skills);
    setField("titles", details.titles);
    setField("experience", details.experience);
    setField("education", details.education);
    setField("location", details.location);
    status.hidden = true;
    detailsPanel.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    if (invocation !== resumeReadInvocation) return;
    setStatus(error?.message || "We couldn’t read this file. Try another PDF or DOCX.", "error");
  }
}

function removeResume() {
  resumeReadInvocation += 1;
  fileInput.value = "";
  selectedResume.hidden = true;
  selectedResumeName.textContent = "";
  dropzone.hidden = false;
  detailsPanel.hidden = false;
  status.hidden = true;
  savedNote.hidden = true;
  for (const name of ["skills", "titles", "experience", "education", "location"]) setField(name, "");
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value != null) node.textContent = value;
  return node;
}

function displayDate(value) {
  if (!value) return "Date not stated";
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? "Date not stated" : `Posted or updated ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(parsed)}`;
}

function validApplyUrl(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function makeSkillSummary(match) {
  const summary = element("div", "skill-summary");
  if (!match.jobSkills.length) {
    summary.append(element("p", "skill-line", "The job description does not state specific skills."));
    return summary;
  }
  const matched = element("p", "skill-line");
  matched.append(element("strong", "skill-label skill-label-match", "In your resume"));
  matched.append(document.createTextNode(match.matchedSkills.length ? match.matchedSkills.join(", ") : "None of the listed skills"));
  const missing = element("p", "skill-line");
  missing.append(element("strong", "skill-label skill-label-missing", "Not in your resume"));
  missing.append(document.createTextNode(match.missingSkills.length ? match.missingSkills.join(", ") : "You have all listed skills"));
  summary.append(matched, missing);
  return summary;
}

const SAFE_DESCRIPTION_TAGS = new Set([
  "p", "div", "span", "br", "hr", "h1", "h2", "h3", "h4", "h5", "strong", "b", "em", "i", "u",
  "ul", "ol", "li", "blockquote", "pre", "code", "a", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "sup", "sub", "dl", "dt", "dd",
]);
const DROP_DESCRIPTION_TAGS = new Set(["script", "style", "svg", "math", "iframe", "object", "embed", "form", "input", "button", "video", "audio", "source", "img", "link", "meta"]);

function sanitizeDescription(rawHtml) {
  const decoder = document.createElement("textarea");
  decoder.innerHTML = String(rawHtml ?? "");
  let decoded = decoder.value;
  if (/&lt;\/?(?:p|div|h[1-5]|ul|ol|li|br|strong|table)\b/i.test(decoded)) {
    decoder.innerHTML = decoded;
    decoded = decoder.value;
  }
  const template = document.createElement("template");
  template.innerHTML = decoded;
  const clean = document.createDocumentFragment();

  function copyNode(source, destination) {
    if (source.nodeType === Node.TEXT_NODE) {
      destination.append(document.createTextNode(source.nodeValue ?? ""));
      return;
    }
    if (source.nodeType !== Node.ELEMENT_NODE) return;
    const tag = source.tagName.toLowerCase();
    if (DROP_DESCRIPTION_TAGS.has(tag)) return;
    if (!SAFE_DESCRIPTION_TAGS.has(tag)) {
      for (const child of source.childNodes) copyNode(child, destination);
      return;
    }
    const element = document.createElement(tag);
    if (tag === "a") {
      try {
        const url = new URL(source.getAttribute("href"), window.location.href);
        if (["https:", "http:", "mailto:"].includes(url.protocol)) {
          element.href = url.href;
          element.target = "_blank";
          element.rel = "noopener noreferrer nofollow";
        }
      } catch {
        // Keep the link text while discarding an invalid link target.
      }
    }
    for (const child of source.childNodes) copyNode(child, element);
    destination.append(element);
  }

  for (const child of template.content.childNodes) copyNode(child, clean);
  return clean;
}

function renderJobCard(match, nearReason = "") {
  const card = element("article", "job-card");
  const main = element("div", "job-card-main");
  const company = element("p", "job-company", match.company || "Company not stated");
  const title = element("h3", "job-title", match.title || "Role not stated");
  const metadata = element("p", "job-meta", `${match.location || "Location not stated"}  ·  ${displayDate(match.datePosted)}`);
  const skillLine = element("p", "job-skill-line");
  if (match.matchedSkills.length) {
    skillLine.append(element("span", "skill-label skill-label-match", "MATCHED"));
    skillLine.append(document.createTextNode(` ${match.matchedSkills.slice(0, 4).join(" · ")}${match.matchedSkills.length > 4 ? ` +${match.matchedSkills.length - 4}` : ""}`));
  } else {
    skillLine.textContent = match.jobSkills.length ? "No listed resume skills found in this role" : "Skills not stated";
  }
  main.append(company, title, metadata, skillLine);
  const score = element("div", "score-block");
  score.append(element("strong", "score-value", String(match.score)), element("span", "score-caption", "MATCH"));
  const footer = element("div", "job-card-footer");
  const reason = element("p", "match-explanation", match.scoreExplanation);
  const details = element("button", "detail-button", "Role details ↗");
  details.type = "button";
  details.addEventListener("click", () => openJobDetails(match));
  footer.append(reason, details);
  card.append(main, score, footer);
  if (nearReason) card.append(element("p", "near-reason", `Near miss: ${nearReason}`));
  return card;
}

let activeDetailId = null;

function openJobDetails(match) {
  activeDetailId = match.id;
  jobDetailContent.replaceChildren();
  const company = element("p", "eyebrow", match.company || "Company not stated");
  const title = element("h2", "dialog-title", match.title || "Role not stated");
  title.id = "dialog-title";
  const meta = element("p", "dialog-meta", `${match.location || "Location not stated"}  ·  ${displayDate(match.datePosted)}`);
  const score = element("div", "dialog-score", `${match.score}% profile match`);
  const explanation = element("p", "dialog-explanation", match.scoreExplanation);
  jobDetailContent.append(company, title, meta, score, explanation);

  const skillsHeading = element("h3", "detail-section-heading", "Skills");
  jobDetailContent.append(skillsHeading, makeSkillSummary(match));
  const experienceHeading = element("h3", "detail-section-heading", "Experience");
  let experienceText = "Not stated in the role description or your profile.";
  if (match.requiredYears !== null && document.querySelector("#experience").value !== "") {
    const years = Number(document.querySelector("#experience").value);
    experienceText = match.experienceGap > 0
      ? `The role asks for about ${match.requiredYears} years. Your profile lists ${years}, a gap of ${match.experienceGap} year${match.experienceGap === 1 ? "" : "s"}.`
      : `The role asks for about ${match.requiredYears} years. Your profile lists ${years}, which meets that stated requirement.`;
  } else if (match.requiredYears !== null) {
    experienceText = `The role asks for about ${match.requiredYears} years. Your experience is not stated in your profile.`;
  }
  jobDetailContent.append(experienceHeading, element("p", "detail-copy", experienceText));

  jobDetailContent.append(element("h3", "detail-section-heading", "Full description"));
  const description = element("div", "job-description");
  const loading = element("span", "description-loading");
  const spinner = element("span", "loading-spinner");
  spinner.setAttribute("aria-hidden", "true");
  loading.append(spinner, element("span", "loading-copy", "Loading full description…"));
  description.append(loading);
  jobDetailContent.append(description);
  const applyUrl = validApplyUrl(match.applyUrl);
  if (applyUrl) {
    const apply = element("a", "button-primary apply-link", "Apply on company website ↗");
    apply.href = applyUrl;
    apply.target = "_blank";
    apply.rel = "noopener noreferrer";
    jobDetailContent.append(apply);
  }
  jobDialog.showModal();
  requestJobDescription(match.id).then((result) => {
    if (activeDetailId === match.id) {
      const safeContent = sanitizeDescription(result.html);
      const containsMarkup = /(?:&lt;|<)\/?[a-z][a-z0-9]*\b/i.test(result.html);
      description.classList.toggle("is-plain-text", !containsMarkup);
      if (!safeContent.childNodes.length) description.textContent = "Description not stated by the source.";
      else description.replaceChildren(safeContent);
    }
  }).catch((error) => {
    if (activeDetailId === match.id) description.textContent = error?.message || "The description couldn’t be loaded.";
  });
}

async function showMatches() {
  const invocation = ++loadInvocation;
  const profile = Object.fromEntries(new FormData(document.querySelector("#resume-form")));
  profile.location = filtersForm.hidden ? "India" : filtersForm.elements.location.value.trim() || "India";
  clearTimeout(locationRescoreTimer);
  pendingLocation = null;
  locationRescoreRequest += 1;
  savedNote.hidden = true;
  resultsSection.hidden = false;
  resultsWelcome.hidden = true;
  showLoading("Loading and matching in the background. Your profile controls stay available.");
  try {
    const [workerData, companiesResponse] = await Promise.all([
      requestScores(profile),
      fetch("companies.json", { cache: "no-cache" }),
    ]);
    if (invocation !== loadInvocation) return;
    trackedCompanies = companiesResponse.ok ? await companiesResponse.json() : [];
    const options = document.querySelector("#company-options");
    options.replaceChildren(...trackedCompanies.map((company) => {
      const option = document.createElement("option");
      option.value = company.name;
      return option;
    }));
    allMatches = workerData.matches;
    lastDataMetadata = workerData.metadata;
    reviewedProfile = profile;
    scoredLocation = String(reviewedProfile.location ?? "").trim() || "India";
    filtersForm.hidden = false;
    if (!document.querySelector("#matching-results-header").dataset.ready) {
      filtersForm.reset();
      document.querySelector("#matching-results-header").dataset.ready = "true";
    }
    document.querySelector("#matching-results-header").hidden = false;
    showDataStatus(lastDataMetadata);
    renderListings(true);
  } catch (error) {
    if (invocation !== loadInvocation) return;
    resultsSection.setAttribute("aria-busy", "false");
    dataStatus.textContent = error?.message || "Job listings couldn’t be loaded. Try refreshing the page.";
    dataStatus.className = "data-status data-status-error";
    dataStatus.hidden = false;
  }
}

function companyMatch(name) {
  const normalized = name.trim().toLocaleLowerCase();
  return normalized ? trackedCompanies.find((company) => company.name.toLocaleLowerCase() === normalized) ?? null : null;
}

function inferredMode(job) {
  return job.workMode || "not stated";
}

function inferredLevel(job) {
  const title = String(job.title ?? "").toLowerCase();
  if (/\b(intern(ship)?|co-op)\b/.test(title) || job.jobType === "Internship") return "Internship";
  if (/\b(entry[ -]?level|junior|jr\.?|graduate|new grad|early career)\b/.test(title)) return "Entry-level";
  if (/\b(mid[ -]?level|intermediate)\b/.test(title)) return "Mid-level";
  if (/\b(lead|manager|director|head of|principal|staff)\b/.test(title)) return "Lead / Manager";
  if (/\b(senior|sr\.?)\b/.test(title)) return "Senior";
  return "not stated";
}

function locationMatches(job, query) {
  const location = String(job.location ?? "").toLowerCase();
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  if (location.includes(needle)) return true;
  if (/\b(remote|anywhere|worldwide|global)\b/.test(location)) return true;
  return false;
}

function filterReasons(job, filters) {
  const reasons = [];
  if (filters.role && !String(job.title ?? "").toLowerCase().includes(filters.role.toLowerCase())) reasons.push(`role title does not include “${filters.role}”`);
  if (!locationMatches(job, filters.location)) reasons.push(`location is not ${filters.location}`);
  if (filters.mode && inferredMode(job).toLowerCase() !== filters.mode.toLowerCase()) reasons.push(`work mode is ${inferredMode(job)}`);
  if (filters.level && inferredLevel(job).toLowerCase() !== filters.level.toLowerCase()) reasons.push(`experience level is ${inferredLevel(job)}`);
  if (filters.type && String(job.jobType ?? "not stated").toLowerCase() !== filters.type.toLowerCase()) reasons.push(`job type is ${job.jobType ?? "not stated"}`);
  if (filters.date) {
    const date = job.datePosted ? new Date(job.datePosted).valueOf() : NaN;
    const age = Date.now() - date;
    if (!Number.isFinite(date) || age < 0 || age > Number(filters.date) * 24 * 60 * 60 * 1000) reasons.push(`date is outside the past ${filters.date} day${filters.date === "1" ? "" : "s"}`);
  }
  return reasons;
}

function drawPage(list, items, page, pageSize, pager, label, renderItem) {
  list.replaceChildren();
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(Math.max(page, 1), pageCount);
  for (const item of items.slice((safePage - 1) * pageSize, safePage * pageSize)) list.append(renderItem(item));
  pager.hidden = pageCount <= 1;
  pager.querySelector('[data-page-action="previous"]').disabled = safePage <= 1;
  pager.querySelector('[data-page-action="next"]').disabled = safePage >= pageCount;
  label.textContent = `Page ${safePage} of ${pageCount}`;
  return safePage;
}

function renderListings(resetPages = false) {
  if (resetPages) { currentMatchPage = 1; currentNearPage = 1; }
  const values = Object.fromEntries(new FormData(filtersForm));
  const desiredLocation = values.location.trim() || "India";
  if (desiredLocation.toLowerCase() !== scoredLocation.toLowerCase() && desiredLocation !== pendingLocation) {
    scheduleLocationScores(desiredLocation);
  } else if (desiredLocation.toLowerCase() === scoredLocation.toLowerCase() && pendingLocation) {
    clearTimeout(locationRescoreTimer);
    pendingLocation = null;
    locationRescoreRequest += 1;
    showDataStatus();
  }
  const searchText = values.company.trim();
  const selectedCompany = companyMatch(searchText);
  const companyHint = document.querySelector("#filter-note");
  const filterFooter = companyHint.parentElement;
  const unlisted = searchText && !selectedCompany && !trackedCompanies.some((company) => company.name.toLowerCase().includes(searchText.toLowerCase()));
  const partial = searchText && !selectedCompany && !unlisted;
  if (unlisted) {
    companyHint.hidden = true;
  } else if (partial) {
    companyHint.textContent = "Choose a tracked company from the suggestions to see its roles.";
    companyHint.className = "filter-note";
    companyHint.hidden = false;
  } else {
    companyHint.hidden = true;
  }
  filterFooter.classList.toggle("has-note", partial);
  const filters = { ...values, role: values.role.trim(), location: values.location.trim() };
  const companyJobs = selectedCompany ? allMatches.filter((job) => job.company.toLowerCase() === selectedCompany.name.toLowerCase()) : allMatches;
  const matches = unlisted || partial ? [] : companyJobs.filter((job) => filterReasons(job, filters).length === 0);
  const nearMisses = selectedCompany ? companyJobs
    .map((job) => ({ job, reasons: filterReasons(job, filters) }))
    .filter((item) => item.reasons.length)
    .sort((a, b) => b.job.score - a.job.score) : [];
  document.querySelector("#results-title").textContent = selectedCompany ? `Matches at ${selectedCompany.name}` : "Job matches";
  const summary = document.querySelector("#results-summary");
  summary.textContent = selectedCompany ? `${companyJobs.length} tracked open role${companyJobs.length === 1 ? "" : "s"}` : "";
  summary.hidden = !selectedCompany;
  document.querySelector("#matching-heading").textContent = "Matching roles";
  document.querySelector("#match-count").textContent = `${matches.length.toLocaleString()} role${matches.length === 1 ? "" : "s"}`;
  const matchPageCount = Math.max(1, Math.ceil(matches.length / MATCH_PAGE_SIZE));
  currentMatchPage = Math.min(currentMatchPage, matchPageCount);
  currentMatchPage = drawPage(jobList, matches, currentMatchPage, MATCH_PAGE_SIZE, document.querySelector("#match-pagination"), document.querySelector("#match-page-label"), (job) => renderJobCard(job));
  if (!matches.length) jobList.append(element("div", "empty-state", unlisted ? "We don’t track this company yet." : "No roles match these filters right now. Try changing a filter or check again after the next job update."));

  const nearSection = document.querySelector("#near-misses-section");
  nearSection.hidden = !selectedCompany || !nearMisses.length;
  if (selectedCompany && nearMisses.length) {
    document.querySelector("#near-count").textContent = `${nearMisses.length} role${nearMisses.length === 1 ? "" : "s"}`;
    document.querySelector("#near-misses-note").textContent = `These ${selectedCompany.name} roles missed one or more selected filters. Each role lists the reason.`;
    const nearPageCount = Math.max(1, Math.ceil(nearMisses.length / NEAR_PAGE_SIZE));
    currentNearPage = Math.min(currentNearPage, nearPageCount);
    currentNearPage = drawPage(document.querySelector("#near-miss-list"), nearMisses, currentNearPage, NEAR_PAGE_SIZE, document.querySelector("#near-pagination"), document.querySelector("#near-page-label"), ({ job, reasons }) => renderJobCard(job, reasons.join("; ")));
  }
}

function scheduleLocationScores(location) {
  clearTimeout(locationRescoreTimer);
  pendingLocation = location;
  const request = ++locationRescoreRequest;
  showLoading("Updating location scores in the background…");
  locationRescoreTimer = setTimeout(async () => {
    try {
      const result = await requestScores({ ...reviewedProfile, location });
      if (request !== locationRescoreRequest || pendingLocation !== location) return;
      allMatches = result.matches;
      scoredLocation = location;
      pendingLocation = null;
      showDataStatus();
      renderListings(false);
    } catch (error) {
      if (request !== locationRescoreRequest) return;
      pendingLocation = null;
      resultsSection.setAttribute("aria-busy", "false");
      dataStatus.textContent = error?.message || "Could not update location match scores.";
      dataStatus.className = "data-status data-status-error";
      dataStatus.hidden = false;
    }
  }, 220);
}

filtersForm.addEventListener("input", () => renderListings(true));
filtersForm.addEventListener("change", () => renderListings(true));
filtersForm.addEventListener("reset", () => setTimeout(() => renderListings(true), 0));
for (const [id, pageState, size, listGetter, itemsGetter, pagerId, labelId, renderItem] of [
  ["match-pagination", "match", MATCH_PAGE_SIZE, () => jobList, () => {
    const values = Object.fromEntries(new FormData(filtersForm));
    const company = companyMatch(values.company);
    const filters = { ...values, role: values.role.trim(), location: values.location.trim() };
    return allMatches.filter((job) => (!company || job.company.toLowerCase() === company.name.toLowerCase()) && filterReasons(job, filters).length === 0);
  }, "match-pagination", "match-page-label", (job) => renderJobCard(job)],
  ["near-pagination", "near", NEAR_PAGE_SIZE, () => document.querySelector("#near-miss-list"), () => {
    const values = Object.fromEntries(new FormData(filtersForm));
    const company = companyMatch(values.company);
    const filters = { ...values, role: values.role.trim(), location: values.location.trim() };
    return company ? allMatches.filter((job) => job.company.toLowerCase() === company.name.toLowerCase()).map((job) => ({ job, reasons: filterReasons(job, filters) })).filter((item) => item.reasons.length).sort((a, b) => b.job.score - a.job.score) : [];
  }, "near-pagination", "near-page-label", ({ job, reasons }) => renderJobCard(job, reasons.join("; "))],
]) {
  const pager = document.querySelector(`#${id}`);
  pager.addEventListener("click", (event) => {
    const action = event.target.closest("[data-page-action]")?.dataset.pageAction;
    if (!action) return;
    if (pageState === "match") currentMatchPage += action === "next" ? 1 : -1;
    else currentNearPage += action === "next" ? 1 : -1;
    const current = pageState === "match" ? currentMatchPage : currentNearPage;
    const actual = drawPage(listGetter(), itemsGetter(), current, size, pager, document.querySelector(`#${labelId}`), renderItem);
    if (pageState === "match") currentMatchPage = actual;
    else currentNearPage = actual;
  });
}

fileInput.addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  handleFile(file);
  event.target.value = "";
});
document.querySelector("#remove-resume").addEventListener("click", removeResume);
for (const eventName of ["dragenter", "dragover"]) {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.add("is-dragging");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.remove("is-dragging");
  });
}
dropzone.addEventListener("drop", (event) => handleFile(event.dataTransfer?.files?.[0]));

document.querySelector("#continue-button").addEventListener("click", () => {
  showMatches();
});

document.querySelector("#close-dialog").addEventListener("click", () => jobDialog.close());
jobDialog.addEventListener("close", () => { activeDetailId = null; });
jobDialog.addEventListener("click", (event) => {
  if (event.target === jobDialog) jobDialog.close();
});
