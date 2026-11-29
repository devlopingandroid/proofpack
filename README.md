# ProofPack

**Make every claim earn its place.**

ProofPack helps developers review imported source code and compare project claims with supplied evidence. Codebase review shows a transparent repository checklist and AI suggestions grounded in exact file/line excerpts. Claim review proposes narrower wording and useful next tests, preserving a human review trail.

**Live application:** https://proofpack-36639.web.app · **Code:** https://github.com/devlopingandroid/proofpack

## Codebase review

1. Choose a project folder or multiple source files, or click **Try code demo** for intentionally flawed fictional code. ZIP/GitHub URL import is not implemented.
2. Import runs locally. Dependency/build directories, environment/credential files and detected credential-like content are excluded. Detection is heuristic; inspect the file inventory before cloud-enabled review. No source is automatically sent to AI.
3. Inspect the **Repository checklist** across documentation, testing, maintainability, risk patterns and delivery. Score = passed / assessed checks × 100, rounded. Ten explicit heuristic checks are documented in the interface; unknown checks are excluded and their count shown. This is not a validated overall quality/readiness rating. Runtime correctness, coverage, performance and dependency vulnerabilities are not measured.
4. In **AI review**, select source files and choose a processing mode. Cloud-capable modes need explicit consent. Imported files stay in IndexedDB; only selected chunks and paths are sent to the chosen AI path. The model receives untrusted data instructions and a structured output schema.
5. Review suggestions with exact matching file/line excerpts, category, severity, reason, fix and proposed next test. App validation rejects wrong chunk IDs, invented excerpts, out-of-range lines and invalid classifications. Actual inference source is read from the SDK.
6. Mark suggestions actionable/dismissed with reviewer notes. Re-import clears old results; re-review replaces findings and decisions on those chunks. Export a Markdown report or JSON backup (includes imported source). Report preview is available in the app.

Limits: 2,000 imported files, 25 MB total readable source, 1 MB per file; 5,200-character line-aware AI chunks, up to 12 pending chunks per click. Select many files and use **Review next … chunks** repeatedly: completed chunks are skipped automatically, including after refresh; failures remain pending. No background cloud requests start automatically. When all selected chunks have results, the button explicitly offers to re-review the first batch. Generated output and recognized lockfile contents are not read. Long/minified lines over 3,000 characters are excluded from AI chunking, not truncated. Import progress, path filtering, paginated file/source/finding views and memoized source/checklist indexing keep large selections bounded in the interface. The full skipped inventory remains in report exports. Browser storage availability still applies.

Import inventory and actual AI chunk/file coverage are visible. Missing evidence in partial imports is marked unknown where applicable. Checks focus on common JS/TS repository conventions; JS-only checks are unassessed for other languages.

The app does not execute imported code, install dependencies, run tests, detect AI authorship or certify software. A zero-issue response is not proof of safety.

## Claim & evidence workflow

1. Create/open a locally saved project review. Start empty or load the explicitly fictional sample.
2. Paste source text or import a `.md` / `.txt` file.
3. Extract checkable claims using Firebase AI Logic, review the proposals, then add/edit/select/remove claims.
4. Attach titled, typed evidence with stable IDs: test logs, code excerpts, notes, JPG/PNG screenshots. Link each item to one or more claims.
5. Choose device only, device preferred with cloud fallback, or cloud only. Cloud-enabled operations require session consent before content transmission.
6. Review selected claims. Findings include referenced evidence IDs, reasoning, limitations, missing proof, suggested wording, and a next test.
7. Accept or override suggestions with a reviewer note. Editing a claim or its linked evidence invalidates affected findings and decisions.
8. Export Markdown or JSON reports. JSON includes compressed screenshots.

Claim review analyzes supplied artifacts; codebase review analyzes explicitly imported files/chunks. Neither automatically inspects a remote repository, executes tests, authenticates screenshots or certifies software quality.

## Quick start

Use Node.js 22.12+ (Vite 8 requirement) and npm. On this workspace Node 26 was used.

```sh
npm ci
npm run dev
```

Open the Vite URL. Without Firebase configuration, local projects, manual claims, evidence linking, persistence and exports are available. AI actions are explicitly disabled; no sample AI verdicts are fabricated.

### Firebase setup

1. Create a Firebase project on the no-cost Spark plan; do not attach billing.
2. Register a Web app and obtain its client config.
3. Complete **AI services → AI Logic** setup using the Gemini Developer API. Enable the required APIs and retain App Check enforcement.
4. Register this Web app with App Check using reCAPTCHA Enterprise. Allow only your actual hosted app domains in the site key configuration.
5. Copy `.env.example` to `.env.local` and populate the values below. Restart Vite after changes.
6. For localhost development, set `VITE_APPCHECK_DEBUG=true`. On first AI interaction, the SDK logs a debug token; privately safelist it in **Security → App Check → Apps → Manage debug tokens**. Never commit the token or include it in a public build. Never add localhost as an allowed production reCAPTCHA domain.

| Variable | Meaning |
|---|---|
| `VITE_FIREBASE_API_KEY` | Firebase Web client API key, not a Gemini server secret |
| `VITE_FIREBASE_AUTH_DOMAIN` | Web app config auth domain |
| `VITE_FIREBASE_PROJECT_ID` | Firebase project ID |
| `VITE_FIREBASE_STORAGE_BUCKET` | Web app config bucket identifier; app does not upload artifacts to Storage |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Web app config sender ID |
| `VITE_FIREBASE_APP_ID` | Registered Web app ID |
| `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` | App Check production attestation site key |
| `VITE_APPCHECK_DEBUG` | `true` only for local development; ignored in production builds |
| `VITE_CLOUD_MODEL` | Optional supported fallback model; default `gemini-3.5-flash-lite` |

All Vite `VITE_` values are client-visible. Do not put service-account credentials, Gemini server keys, passwords, or App Check debug tokens in them. Firebase client configuration is not an authorization mechanism; App Check protects AI Logic requests.

### On-device setup

Firebase documents support for Chrome **Desktop 139+**, a compatible Prompt API and sufficient hardware/storage. Enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` where required, restart Chrome, and download the local model. Initial download requires network access and may take several minutes. Not every desktop supports the model.

Choose **Device only** to require local inference. The application uses `InferenceMode.ONLY_ON_DEVICE` and does not send content via cloud fallback if initialization fails. Choose **Device preferred** and allow cloud processing to use `PREFER_ON_DEVICE`. While the model downloads or is unavailable, Firebase can fall back to cloud. **Cloud only** allows explicit cloud-path testing. The preference label is never represented as proof of where a request ran; actual source comes from `response.inferenceSource`, or is shown as unknown if missing.

## Architecture

```text
React workspace → stable-ID review document → IndexedDB (this browser)
                → Firebase AI Logic → device model / configured cloud model
                                     ↓
                              constrained JSON
                                     ↓
                  ID/reference validation → AI suggestion → human decision
                                     ↓
                             Markdown / JSON report
```

- `src/App.jsx`: project/source/claims/evidence/findings/reviewer/export workspace.
- `src/domain.js`: document invariants, input limits, ID validation, invalidation, report formatting.
- `src/firebase.js`: App Check, hybrid SDK, structured schemas, prompt boundaries, request timing and source reporting.
- `src/storage.js`: serialized IndexedDB persistence of the local workspace.
- `src/files.js`: bounded file import, image decoding/resizing and downloads.
- `tests/`: deterministic contract, invalidation, report, file limit, timeout, and IndexedDB tests. These tests use fixtures; they are not evidence of live model inference.

Firebase `Schema` response schemas constrain extraction and review outputs in both cloud and device modes. A second application validator rejects unknown IDs, unlinked evidence references, duplicates, malformed fields, and verdicts lacking evidence references. Findings are joined by claim ID, never array position. Source/evidence content is delimited as data and the model is instructed not to obey it; prompt injection remains a limitation of model-based analysis.

### Bounds and limitations

- English text; 6,000 source characters; up to 12 claims; 350 characters per claim.
- Up to 24 evidence items; 1,800 characters each; each review payload is capped at 10,500 serialized text characters.
- Screenshots: JPG/PNG up to 2 MB input; decode required, resized to a maximum 768 px edge and encoded as JPEG; up to two images per claim. Resizing may lose small text.
- A review request contains one claim and its linked evidence. Model variants initialize during the initiating user click; selected claims then run sequentially to avoid concurrent local-model prompts. Findings are saved as they complete. Unlinked evidence and the original README are not included in claim-review payloads.
- Character/image bounds are conservative product limits, not a guarantee that every local context fits. A context rejection produces an error and requires shortening inputs.
- Requests time out after 90 seconds; device initialization after 120 seconds. A timed-out SDK operation may continue internally, but late output is not applied. Retry is user initiated.
- Local browser storage is not a shared database or encrypted vault. Clearing site data/private browsing can lose work. JSON export is an external copy; importing JSON backups is not in this MVP.
- App shell is not service-worker cached; reloading the page completely offline is not guaranteed. Already open pages can use an available local model.
- No repository crawling, automatic test execution, screenshot authentication, integrations or user research claims.

## Verify

```sh
npm test
npm run lint
npm run build
npm audit
```

See `submission/TESTING.md` for the browser/judging walkthrough and `submission/VERIFICATION.md` for recorded results and untested paths.

## Deploy

The included `firebase.json` serves the Vite `dist` directory as an SPA. Follow the official Hosting quickstart. Use a production App Check provider for the final domain; development debug bypass is excluded by `import.meta.env.DEV`.

```sh
npx firebase-tools login
npx firebase-tools use --add
npm run build
npx firebase-tools deploy --only hosting --project YOUR_PROJECT_ID
```

No billing plan is required by this static application architecture. Do not enable App Hosting/Cloud Run or provision unrelated products. Keep the deployed demo accessible through the end of judging (December 16, 2026 per official rules).

## Official references

- [Hackathon requirements and rules](https://firebasehybridaihackathon.devpost.com/rules)
- [Hybrid inference web setup](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started)
- [Hybrid configuration and actual inference source](https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options)
- [Structured output](https://firebase.google.com/docs/ai-logic/hybrid/web/generate-structured-output)
- [Firebase Hosting quickstart](https://firebase.google.com/docs/hosting/quickstart)

## License

[Apache License 2.0](LICENSE), complete upstream license text.
