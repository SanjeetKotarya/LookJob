export const SKILL_TERMS = [
  "JavaScript", "TypeScript", "Python", "Java", "C++", "C#", "Go", "Golang", "Rust", "PHP", "Ruby", "Swift", "Kotlin", "SQL", "HTML", "CSS",
  "React", "Next.js", "Vue", "Angular", "Node.js", "Express", "Django", "Flask", "Spring Boot", "REST API", "GraphQL", "Microservices",
  "AWS", "Amazon Web Services", "Azure", "Google Cloud", "GCP", "Docker", "Kubernetes", "Terraform", "Linux", "CI/CD", "Git", "GitHub",
  "PostgreSQL", "MySQL", "MongoDB", "Redis", "Elasticsearch", "Kafka", "Snowflake", "BigQuery", "Data analysis", "Data engineering", "Machine learning", "Deep learning", "NLP", "Generative AI", "LLM",
  "Product management", "Project management", "Agile", "Scrum", "Jira", "Figma", "UX design", "UI design", "User research", "Salesforce", "CRM", "SEO", "Digital marketing", "Content strategy", "Financial modeling", "Excel", "Tableau", "Power BI",
  "Communication", "Leadership", "Stakeholder management", "Customer success", "Recruiting", "Human resources", "Operations", "Business development", "Account management", "Copywriting", "Testing", "Quality assurance", "Cybersecurity", "Networking",
  "Google ADK", "Gemini API", "RAG", "FAISS", "MCP", "LLM evaluation", "FastAPI", "SQLite", "DuckDB", "pandas", "NumPy", "SciPy", "statsmodels",
  "A/B testing", "Funnel analysis", "Cohort analysis", "React.js", "Firebase", "Streamlit", "OpenCV", "Blender", "Unreal Engine", "Fusion 360",
  "User flows", "Wireframing", "Prototyping", "Design systems", "Visual identity", "Motion graphics", "FigJam", "Illustrator", "Photoshop", "After Effects", "Premiere Pro",
  "AI engineering", "Product design", "Product designer", "UI/UX design", "Data analytics", "Data visualization", "Experiment design", "E-commerce analytics",
];

const TITLE_HINTS = /\b(engineer|developer|designer|manager|director|analyst|architect|consultant|specialist|scientist|researcher|administrator|recruiter|writer|editor|marketer|accountant|sales|intern|lead|founder|product owner|programmer|technician|coordinator|associate|executive|officer|professor|teacher|nurse|doctor|lawyer|attorney)\b/i;
const EDUCATION_HINTS = /\b(bachelor|master|ph\.?d|doctorate|b\.?tech|m\.?tech|b\.?e\.?|m\.?e\.?|b\.?sc|m\.?sc|b\.?a\.?|m\.?a\.?|mba|diploma|associate degree|high school|university|college|institute)\b/i;

function cleanLines(text) {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/[\t ]+/g, " ")
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^[-\u2022*\u25aa\u25cf]\s*/, ""))
    .filter(Boolean);
}

function unique(values) {
  return [...new Map(values.map((value) => [value.toLowerCase(), value])).values()];
}

function extractKnownSkills(text) {
  const found = [];
  for (const skill of SKILL_TERMS) {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, "iu").test(text)) found.push(skill);
  }
  return found.filter((skill) => !found.some((other) => other !== skill && other.toLowerCase().startsWith(`${skill.toLowerCase()}.`)));
}

const SKILL_SECTION = /^(technical skills?|skills(?: and expertise)?|key skills|core competencies|areas of expertise|tools and technologies)\s*:?[\s]*(.*)$/i;
const END_SKILL_SECTION = /^(summary|professional summary|profile|education|experience|work experience|employment history|career history|projects|certifications?|training|publications|awards|achievements|languages|references)\s*:?[\s]*$/i;
const SKILL_CATEGORY = /^(?:ai engineering|data\s*(?:&|and)\s*analytics|programming\s*&\s*web|xr[, ]*3d\s*&\s*simulation|product\s*&\s*ui\/?ux|design tools?|programming languages?|frameworks?|tools?|platforms?|databases?|cloud platforms?|technologies|analytics|visual design)\s*$/i;

function extractSkillsFromSection(lines) {
  const captured = [];
  let inSkills = false;
  for (const line of lines) {
    const heading = line.match(SKILL_SECTION);
    if (heading) {
      inSkills = true;
      if (heading[2]) captured.push(heading[2]);
      continue;
    }
    if (!inSkills) continue;
    if (END_SKILL_SECTION.test(line)) break;
    captured.push(line);
  }

  const found = [];
  for (const rawLine of captured) {
    let line = rawLine.replace(/[\u2022\u25aa\u25cf]/g, " ").trim();
    if (!line) continue;
    const colon = line.match(/^([^:]{2,60}):\s*(.*)$/);
    if (colon && SKILL_CATEGORY.test(colon[1].trim())) line = colon[2];
    const segments = line.split(/[;|]/).map((segment) => segment.trim()).filter(Boolean);
    const values = segments.flatMap((segment, index) => {
      if (index === 0 && SKILL_CATEGORY.test(segment)) return [];
      return segment.split(/,(?!\s*(?:Inc\.?|Ltd\.?|LLC)\b)/i);
    });
    for (const value of values) {
      const skill = value.replace(/^[-\s]+|[-\s.]+$/g, "").replace(/\s+/g, " ");
      if (skill.length >= 2 && skill.length <= 60 && /\p{L}/u.test(skill) && !SKILL_CATEGORY.test(skill)) found.push(skill);
    }
  }
  return unique(found);
}

function inferTitlesFromSkills(skills) {
  const normalized = skills.map((skill) => skill.toLowerCase());
  const hasAny = (terms) => terms.some((term) => normalized.includes(term.toLowerCase()));
  const inferred = [];

  if (hasAny(["AI engineering", "generative AI", "LLM", "RAG", "FAISS", "Google ADK", "Gemini API", "MCP", "LLM evaluation"])) {
    inferred.push("AI Engineer");
  }
  if (hasAny(["machine learning", "deep learning", "NLP", "OpenCV", "PyTorch", "TensorFlow", "scikit-learn", "computer vision"])) {
    inferred.push("Machine Learning Engineer");
  }

  const analyticsSignals = ["data analysis", "data analytics", "Power BI", "Tableau", "Excel", "pandas", "NumPy", "DuckDB", "SQL", "A/B testing", "Funnel analysis", "Cohort analysis", "statsmodels"];
  const analyticsCount = analyticsSignals.filter((term) => hasAny([term])).length;
  if (analyticsCount >= 2 || hasAny(["data analytics", "data analysis", "Power BI", "Tableau"])) {
    inferred.push("Data Analyst");
  }

  const designSignals = ["UI design", "UX design", "UI/UX design", "Product design", "Product designer", "Figma", "FigJam", "User research", "User flows", "Wireframing", "Prototyping", "Design systems", "Visual identity", "Motion graphics"];
  const designCount = designSignals.filter((term) => hasAny([term])).length;
  if (hasAny(["UI design", "UX design", "UI/UX design", "User research"]) && designCount >= 2) {
    inferred.push("UI/UX Designer");
  }
  if (hasAny(["Product design", "Product designer"]) || designCount >= 3) {
    inferred.push("Product Designer");
  }

  return unique(inferred);
}

function extractTitles(lines, text, skills) {
  const targetRolePattern = /\b(?:seeking|looking for|targeting|interested in)\s+([^.!?]{2,180}?)\s+(?:roles?|positions?|opportunities)\b/ig;
  const flattenedText = text.replace(/\s+/g, " ");
  const explicitTargets = [];
  for (const match of flattenedText.matchAll(targetRolePattern)) {
    const roles = match[1].split(/,|\s+and\s+/i)
      .map((role) => role.trim().replace(/^(?:a|an|the)\s+/i, ""))
      .filter(Boolean)
      .map((role) => role[0].toUpperCase() + role.slice(1));
    explicitTargets.push(...roles);
  }
  if (explicitTargets.length) {
    return unique(explicitTargets.filter((title) => title.length >= 2 && title.length <= 60)).slice(0, 16);
  }

  const inferredTitles = inferTitlesFromSkills(skills);
  if (inferredTitles.length) return inferredTitles;

  const matches = [];
  for (const line of lines) {
    if (line.length > 160 || !TITLE_HINTS.test(line)) continue;
    if (/^(experience|work experience|employment history|career history|professional summary)\b/i.test(line)) continue;
    if (/\b(20\d{2}|19\d{2})\s*[-\u2013\u2014]/.test(line)) continue;
    const candidate = line.replace(/\s*[|\u2022\u00b7].*$/, "").replace(/\s*\((?:remote|hybrid|onsite)[^)]*\)/ig, "").trim();
    if (candidate.length >= 4 && candidate.length <= 80 && TITLE_HINTS.test(candidate)) matches.push(candidate);
  }

  const titlePattern = /\b(?:(?:software|data|ai|product|ux|ui\/?ux|machine learning|platform|frontend|back-end|backend|full-stack)\s+)?(?:engineer|developer|designer|analyst|manager|director|architect|scientist|researcher|consultant|specialist|administrator|recruiter|writer|editor|marketer|accountant|sales|programmer|technician|coordinator|executive|officer)\b/ig;
  for (const match of text.matchAll(titlePattern)) matches.push(match[0].trim());

  return unique(matches.filter((title) => title.length >= 2 && title.length <= 60)).slice(0, 16);
}

function extractExperience(text) {
  const explicit = [
    /\b(\d{1,2})\s*\+?\s+years?\s+(?:of\s+)?(?:relevant\s+)?experience\b/i,
    /\bexperience\s*:?\s*(\d{1,2})\s*\+?\s+years?\b/i,
  ];
  for (const pattern of explicit) {
    const match = text.match(pattern);
    if (match) return Number(match[1]);
  }
  return "";
}

function extractEducation(lines) {
  return unique(lines.filter((line) => line.length <= 140 && EDUCATION_HINTS.test(line))).slice(0, 8);
}

function extractLocation(lines) {
  const label = lines.find((line) => /^(?:location|based in|address)\s*[:|-]/i.test(line));
  if (label) return label.replace(/^(?:location|based in|address)\s*[:|-]\s*/i, "").trim();
  const earlyLines = lines.slice(0, 12);
  const labeled = earlyLines.find((line) => /\b(?:India|United States|United Kingdom|Canada|Australia|Singapore|Germany|France|United Arab Emirates|UAE|Bengaluru|Bangalore|Mumbai|Delhi|Hyderabad|Pune|Chennai|Kolkata|Noida|Gurugram|Gurgaon)\b/i.test(line));
  if (!labeled) return "";
  const cityOrCountry = labeled.match(/\b(?:India|United States|United Kingdom|Canada|Australia|Singapore|Germany|France|United Arab Emirates|UAE|Bengaluru|Bangalore|Mumbai|Delhi|Hyderabad|Pune|Chennai|Kolkata|Noida|Gurugram|Gurgaon)(?:\s*,\s*[A-Za-z .'-]+)?\b/i);
  return cityOrCountry?.[0] ?? "";
}

export function extractResumeDetails(text) {
  const normalized = text.replace(/\r/g, "\n").replace(/\n{3,}/g, "\n\n");
  const lines = cleanLines(normalized);
  const skills = unique([...extractSkillsFromSection(lines), ...extractKnownSkills(normalized)]);
  return {
    skills,
    titles: extractTitles(lines, normalized, skills),
    experience: extractExperience(normalized),
    education: extractEducation(lines),
    location: extractLocation(lines),
  };
}
