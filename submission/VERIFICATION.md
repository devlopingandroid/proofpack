# ProofPack verification record

Recorded November 29, 2026 (IST). This file distinguishes deterministic tests, service smoke checks, and browser checks.

## Generated video walkthrough

- Delivered `outputs/proofpack-demo.mp4` outside this source repository, with separate SRT captions, transcript, poster, YouTube description and a media-verification JSON.
- Media inspected: duration 173.667 seconds, 1920 × 1080, 24 fps, H.264/yuv420p video, AAC English synthetic narration, 22 caption cues, fast-start metadata. Video decoding, sampled rendered frames and non-silent normalized audio were checked. File size approximately 6.25 MB.
- Visuals are an edited sequence of actual deployed-app screenshots captured during this session, cropped to remove browser tabs/account UI; they are not generated mockups or continuous screen recording. Synthetic narration and edited captures are disclosed throughout.
- Fresh recording-session cloud review succeeded on the fictional demo with production App Check. Its cited finding, SDK cloud source, saved actionable decision and report preview were captured. No test execution or successful on-device code-review result is claimed in the video.
- Native screen recorder's region-selection overlay was not exposed by the automation tool, so a continuous screen recording was not produced. Public YouTube upload and participant review of the edited format against contest demonstration expectations remain pending. No public video URL is invented.

## Expanded import limits and resumable source batches

- Increased local code import from 160 files / 2 MB total / 120 KB per file to 2,000 files / 25 MB total / 1 MB per file. Dependency/credential exclusions and explicit skipped-file reporting remain.
- Import yields periodically and reports progress. Source chunk indexing and the checklist are memoized. File paths can be filtered; file lists, source lines and AI findings are paginated. A long skipped inventory displays its first 100 entries with an explicit notice; exports retain the full inventory.
- Source AI review now processes the next 12 pending chunks per explicit click rather than rejecting selections larger than 12 chunks. Persisted results determine the queue, so completed chunks are skipped after refresh; failed chunks remain pending. An explicitly labelled re-review is available once selected chunks are complete. Model prompt size and inference APIs are unchanged.
- `npm test`: 34 passed, including actual 2,000-file import fixtures, exact 25 MB aggregate / 1 MB individual boundaries, overflow reporting, progress callbacks and resumable batch ordering after serialized results. Lint clean; production build and diff checks passed. These are deterministic checks, not a large-import browser performance benchmark; earlier browser verification limits still apply.

## Codebase review extension

- Added local folder/multiple-source import, explicit exclusions and limits, ten-rule checklist with visible formula and parameter gaps, bounded source chunks, exact file/line citation validation, human issue decisions, actual AI coverage, report preview and exports. Imported code is never executed.
- New unit tests cover import filtering before reads, potential credential exclusion, path/size bounds, score formula, partial/unsupported scopes, contiguous bounded chunking, invalid citations and IDs, report limits and code-review persistence.
- Real Node Firebase AI Logic cloud source review passed using the exact production schema/prompt and application citation validator, with `gemini-3.5-flash-lite`. SDK source: IN_CLOUD. On fictional `src/notes.js`, a finding cited the actual `innerHTML` assignment, explained the risk and suggested `textContent`/sanitization plus a next test. The temporary App Check debug registration was revoked successfully. This was a service smoke test, not a production browser-attestation check for this new path.
- `npm test`: 31 passed after the extension; lint clean and production build successful.
- Code and delivery files pushed to public GitHub main at c96585f. Firebase Hosting release succeeded; live index and both assets matched the local production build byte for byte, with HTTP 200. Public GitHub commit verified via its API.
- Hosted Chrome: code demo calculated 30/100 from 3 of 10 local checks, with five parameter breakdowns. AI review ran through production App Check and returned two cited suggestions for `src/notes.js` (raw HTML rendering and unguarded JSON parsing), labelled Actually processed in cloud. No debug provider was used in this browser test.
- Marked the first suggestion actionable with a reviewer note. After refresh, the imported demo, two findings, actual source and human note remained visible in the report preview. Actual browser screenshots saved in the parent outputs folder as `proofpack-code-checklist.png` and `proofpack-code-finding.png`; these capture the app running, not a generated mockup.
- Previous claim-review device/cloud results do not establish that the new code-review schema works on device. Its device-only setup was interrupted by browser tool error `input_required did not complete within 10 MRTR rounds`. No on-device code-review success is claimed. The real folder picker, code-review export dialog and mobile viewport remain browser-verification limits; importer/validation/chunking/persistence/export contents have unit coverage.

## Simplified interface deployment — November 29

- Firebase Hosting release succeeded for `proofpack-36639` at https://proofpack-36639.web.app.
- HTTPS homepage returned 200 and matched the local production index byte for byte.
- Published JavaScript `index-g6RG0QlO.js` and CSS `index-aQOcZYi3.css` returned 200 and matched the local build byte for byte.
- Confirmed the published bundle contains the new demo entry, single-claim review action and Markdown report preview. The interface uses system fonts and three steps: Project, Claims & evidence, Report.
- The unchanged production build previously passed 21 tests, lint and build. This deployment verification checks published files; it does not replace the remaining browser workflow checks.

## Passed

- `npm test`: 19 passing tests. Covers stable IDs, extraction/response validation, evidence references, stale decision invalidation, claim removal, file bounds, payload limits, report contents, human decision requirements, IndexedDB persistence with fake-indexeddb, SDK source normalization, request timeouts, and sequential batch/error isolation.
- `npm run lint`: clean, no warnings.
- `npm run build`: Vite production build succeeds.
- `npm audit --omit=dev`: zero reported vulnerabilities. A transitive gRPC version override resolves the prior findings; this does not imply a full security audit.
- Earlier Chrome localhost checks: empty workspace, sample creation, review-name edits, evidence-note edits, refresh persistence, explicit device-only messaging, and JSON export through the native Save As dialog. The actual exported JSON is at `outputs/proofpack-browser-report.json` outside this repository and contains no fabricated AI results.
- Public repository source pushed successfully; remote main initially verified at b31f544. Complete Apache-2.0 text included.
- Firebase project `proofpack-36639` created on Spark; no billing attached. Web app registered. AI Logic APIs enabled after participant accepted Gemini API terms. App Check enforcement observed as Basic - Enforced.
- Production reCAPTCHA Enterprise score key restricted to `proofpack-36639.web.app` and `proofpack-36639.firebaseapp.com`; linked to App Check via the official REST API. No localhost production domain exception added.
- Actual Node SDK cloud extraction with model `gemini-3.5-flash-lite` succeeded. A second check used the exact production prompts/schemas/validators and performed extraction plus evidence review. It returned `in_cloud`; application now maps installed `InferenceSource` enum values to display labels and preserves the raw value.
- Actual Node SDK evidence review returned C-01, verdict contradicted, reference E-01, narrower offline wording, limitations and a next test. Each temporary debug registration was revoked immediately after the smoke check. These are service checks using debug attestation, not browser production-attestation tests.
- Firebase Hosting production deployment succeeded, and HTTPS GET returned 200 with ProofPack title. Hosted URL: https://proofpack-36639.web.app
- Hosted Chrome extraction succeeded through production App Check (no debug token). That tab had the older source-label mapping; current build fixes the SDK enum mismatch.

## Pending / limits

- Hosted cloud review completed on all three sample claims through production App Check. The broad offline claim was contradicted with E-01, narrower wording and a next test. The interface displayed Actually processed in cloud. A human acceptance with note survived refresh. Current export checks continue.
- Actual device-only extraction succeeded in hosted Chrome, reporting Actually processed on device. It produced twelve proposals, including redundant extrapolations. The revised extraction contract now requires a source excerpt, rejects excerpts absent from the source, and asks for only explicit claims. Proposals can be selected individually. A local evidence review and the revised extraction are being checked.
- Full .md/.txt picker, screenshot decode/upload and mobile keyboard/browser end-to-end checks remain to complete. Unit coverage of file bounds is not the same as browser attachment verification.
- Final UI screenshots and the video recording/public YouTube URL remain pending. The thumbnail PNG has been rendered and visually inspected; it is branding art, not a screenshot of a successful AI review.
- No user research, performance benchmark, certification or full repository audit was performed.
