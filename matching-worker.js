import { sortMatches } from "./matching.js?v=title-skills-only-4";

let jobsPromise;
let jobData;

async function loadJobs() {
  if (jobData) return jobData;
  jobsPromise ??= (async () => {
    const response = await fetch(new URL("./data/jobs.json", import.meta.url), { cache: "no-cache" });
    if (!response.ok) throw new Error(`Job data request failed (${response.status}).`);
    const data = await response.json();
    if (!Array.isArray(data.jobs)) throw new Error("The job data file is not in the expected format.");
    jobData = data;
    return data;
  })();
  try {
    return await jobsPromise;
  } catch (error) {
    jobsPromise = null;
    throw error;
  }
}

self.addEventListener("message", async (event) => {
  const { requestId, action, profile, id } = event.data;
  try {
    const data = await loadJobs();
    if (action === "detail") {
      const job = data.jobs.find((item) => item.id === id);
      if (!job) throw new Error("This role is no longer in the current job snapshot.");
      self.postMessage({ requestId, html: String(job.description ?? "") });
      return;
    }
    const matches = sortMatches(data.jobs, profile);
    self.postMessage({ requestId, matches, metadata: {
      updatedAt: data.updatedAt,
      relevantCompanyCount: data.relevantCompanyCount,
      sourceFailureCount: data.sourceFailureCount,
    } });
  } catch (error) {
    self.postMessage({ requestId, error: error?.message || "Job matching failed." });
  }
});
