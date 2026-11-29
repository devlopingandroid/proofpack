# Judges' testing instructions

Open https://proofpack-36639.web.app in Chrome Desktop. No application account is required. This is hosted on Firebase Hosting with production App Check.

## Codebase review (default)

1. Click **Try code demo**. It contains intentionally flawed fictional source and no pre-generated AI findings. Alternatively choose a project folder or individual supported files. ZIP and GitHub URL import are not implemented. Review skipped files and import limits before proceeding.
2. The demo checklist is calculated locally: 3 of 10 checks pass, so it shows 30/100. Open parameter gaps and inspect their explanations and file/line references. This is an explicit heuristic checklist; test execution, runtime correctness and performance are not assessed.
3. Select **AI review**. Inspect the imported files and source viewer. Imports allow 2,000 files / 25 MB total / 1 MB per file; large file lists and source views are paginated and paths can be filtered. Only checked source chunks are eligible to be sent to AI. Each click reviews up to 12 pending chunks, and actual reviewed chunk/file coverage is shown. Select a larger set and click **Review next … chunks** repeatedly; completed chunks are skipped on later clicks, even after refresh. Failed chunks stay pending; re-review is explicitly labelled after all selected chunks have results.
4. For a reproducible service test choose **Cloud only** and consent to cloud processing. Choose **Device only** for compatible local hardware, or **Device preferred** plus consent for hybrid fallback. First local-model setup may require internet and several minutes.
5. Click **Review next … chunks**. On the fictional sample, inspect suggestions concerning raw HTML rendering or JSON parsing; exact wording/issue count may vary. Each accepted response must match the selected chunk ID and actual line excerpt. Check the actual inference source.
6. Add a reviewer note and mark a suggestion actionable or dismissed. Refresh; open AI review or Report to confirm results and notes survive. Report preview includes the score formula, scope, AI citations, source labels, decisions and skipped files.
7. Re-importing replaces source and clears all old results. Re-reviewing a chunk replaces that chunk's suggestions and decisions. JSON export includes imported source; keep it appropriately private.

See VERIFICATION.md for actual browser/cloud successes and the new code-review device/import/mobile verification limits.

## Claim & evidence review

1. Open the app in recent Chrome Desktop. For on-device inference, Firebase documents Chrome 139+ plus compatible hardware/storage and Prompt API support. Enable the documented multimodal Prompt API flag where required and restart Chrome. A first model download requires internet and can take several minutes.
2. Switch to **Claim & evidence review**, then click **Open demo sample**. It is explicitly fictional data, not real executed test results.
3. Read Processing Control. Choose **Cloud only** and check session consent to test the cloud path. For the hybrid path choose **Device preferred** and consent. For local-only testing choose **Device only**, which cannot cloud-fallback.
4. Review the source text. Optionally create a new review and paste the sample README from `samples/README-sample.md` or import it using the .md/.txt picker. Click **Extract claims with AI**, edit the proposed atomic claims, and add them.
5. Open each claim. Inspect/edit supplied evidence. Add a note, log, code excerpt, or JPG/PNG screenshot; title it and choose linked claims. Screenshot bytes are resized for the review and stored locally.
6. Select claims and click **Review selected claims**. Inspect verdict reasoning, evidence IDs, limitations, missing proof, suggested wording, next tests, and actual reported inference source. A device preference alone is not proof of local processing.
7. On the sample's broad offline claim, expect a cautious finding that accounts for the reported failure without a local model. The exact model wording/verdict may vary; inspect its reasoning against E-01. The narrow persistence claim has a supplied sample log, not an independently executed test.
8. Enter a reviewer note and accept a suggestion. Try an override with a note. Edit the linked evidence and verify the old finding/decision is cleared.
9. Refresh the browser. The active project, evidence, findings, and human notes persist on this origin. Inference mode/consent reset for the new session. Select another saved review in Open review.
10. Export Markdown and JSON. Check stable IDs, evidence inventory, processing source, limitations, and human decision notes. JSON embeds compressed screenshots.

## Error/limit checks

- Import a PDF or a source over 6,000 characters: reject without replacing existing source.
- Attach a GIF or image larger than 2 MB: reject without replacing the current attachment.
- Leave evidence title/content/claim links empty: do not save.
- Link over two screenshots or too much evidence to a claim: fail that review with a useful message.
- Device-only on unsupported hardware: show an availability error; do not switch to cloud.
- App Check errors: verify project/site key and domain registration; for local development, privately safelist the debug token. Never publish that token.
- Quota/network errors: wait/reconnect and retry; no fake verdict should appear.
- A malformed response/unknown reference fails application validation. Unit tests cover these conditions with explicit fixtures; they do not simulate a successful live integration in the product.

## Processing and limitations

Cloud-enabled extraction sends source text. Claim review sends only the selected claim and its linked evidence metadata, text and screenshot pixels. Local mode still may need network for the initial model download or service setup. The app shell is not offline-cached, so a cold offline page reload is not promised.

The application does not execute tests, inspect full repositories, authenticate screenshots or certify readiness. Model output should be human-reviewed before publishing.
