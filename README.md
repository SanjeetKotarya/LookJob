# LookJob

LookJob helps job seekers find open roles that fit their experience. Add a resume, review the details used for matching, and browse a ranked shortlist of roles from public company job boards. Applications always continue on the employer's website.

## Features

- **Resume-based matching:** Reads PDF and DOCX resumes in the browser and extracts skills, target roles, experience, education, and location. Users can review and edit their target roles and location before updating matches.
- **Private by design:** Resume files are parsed on the user's device. They are not uploaded, saved, or included in the published site. LookJob has no account, backend, or database.
- **Clear match scores:** Scores roles from 0 to 100 using skills (65%) and title (35%). If either signal is not stated, it is skipped and the remaining weight is rescaled. Location and experience level are filters, not score inputs.
- **Useful match details:** Job cards show match scores and available skill signals. Role details include the source description, matched or missing skills, and stated experience requirements.
- **Job search and filters:** Search tracked companies and filter by role, location, work mode, experience level, job type, and posted or updated date. Results use pagination to keep the list manageable.
- **Source job details:** Open roles come from public Greenhouse, Lever, and Ashby job board APIs. Job descriptions are displayed with sanitized formatting, and apply buttons open the original employer listing.
- **Daily job refresh:** GitHub Actions refreshes the static job snapshot daily. The site shows the snapshot update time and reports source failures while keeping listings from sources that responded.
- **Responsive workspace:** Resume and profile controls stay in a sidebar beside the job results on larger screens. The layout stacks on smaller screens.

## How it works

1. Choose a PDF or DOCX resume. Text extraction happens locally in the browser.
2. Review the target roles and location, and make any corrections.
3. Update the matches to see ranked openings and refine them with the filters.
4. Open a role's details and apply on the employer's website.

Job listings are collected from tracked company boards and published as a static snapshot with the site. Availability and listing details depend on the information each employer's job board provides. LookJob does not scrape LinkedIn or Naukri and does not submit applications.
