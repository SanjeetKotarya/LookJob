# LookJob

LookJob reads a PDF or DOCX resume in the browser, lets you review the extracted profile, and ranks current India or unrestricted remote roles from public Greenhouse, Lever, and Ashby job boards. Applications open on the employer's site.

There is no application backend, login, database, paid API, or resume upload. The uploaded file is parsed locally and is not saved. PDF.js and Mammoth load from public CDNs; only the library files are requested from those CDNs, not the resume.

## Run locally

Use Python's built in static server from the project folder:

```powershell
python -m http.server 4173
```

Then open <http://localhost:4173>. Keep the terminal open while using the site and press `Ctrl+C` to stop the server. An internet connection is needed for the browser parsing libraries and web fonts.

## Job data

`companies.json` contains the tracked company names, hiring system, and public board ID. The list currently has 88 entries. Check the boards with live public API requests:

```powershell
node scripts/probe_boards.mjs
```

The probe reports companies with currently open India or unrestricted remote postings and any failed boards. The count can change as employers update their listings.

Refresh the static job snapshot by running:

```powershell
node scripts/fetch_jobs.mjs
```

This writes `data/jobs.json`. It includes the update time, open India or unrestricted remote roles, source failures, and job type only when the board provides that information. A failed board is reported while successful sources remain in the snapshot.

## Publish on GitHub Pages

1. Create a public GitHub repository and push the project to its `main` branch. Keep resume files out of the repository. `.gitignore` excludes PDF and DOCX files.
2. In the repository, open **Settings → Pages** and choose **GitHub Actions** as the publishing source.
3. Open **Actions → Refresh jobs and deploy site**, then run the workflow once. Later pushes to `main` deploy automatically. A scheduled run refreshes and deploys the site every day at 05:23 UTC; **Run workflow** can also start a refresh manually.
4. Find the published URL in the successful workflow run or under **Settings → Pages**.

The workflow fetches job data, prepares an allowlisted set of public site files in `site-dist/`, and deploys that directory. It does not upload the workspace or repository root as the Pages artifact. The generated job snapshot is published at the site's `data/jobs.json` path and is not committed by the scheduled run.

If the repository uses a default branch other than `main`, update the `push.branches` entry in `.github/workflows/pages.yml` to that branch. Scheduled and manual runs use the repository's default branch.

## Matching and filters

Matching runs in a browser Web Worker so the interface remains available while roles are scored. The score weights skills (45%), title (25%), stated experience requirements (20%), and location (10%). Signals without enough stated information are skipped and the remaining weights are rescaled. The workspace keeps resume upload and profile editing in a left pane and results in a separately scrolling right pane on desktop; the panes stack on small screens. The results page includes company suggestions, location and role search, work mode, experience level, job type and date filters, plus pagination. Job descriptions preserve safe headings, paragraphs, lists, and emphasis, and apply links point to the source board.
