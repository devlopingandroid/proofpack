# ProofPack submission copy

Submission copy for the implemented product. See VERIFICATION.md for actual test outcomes and CHECKLIST.md for final submission gates.

## Project name

ProofPack

## Elevator pitch (under 200 characters)

ProofPack reviews imported code and project claims with transparent checklists, cited AI findings, suggested fixes and human decisions using Firebase AI Logic.

## Inspiration

“Works offline.” “Supports every platform.” “Your data stays private.” A project's description can promise more than its supplied tests establish. We wanted a practical review workspace that helps builders show what supports each promise before publishing a README, release note, or hackathon submission.

## What it does

Codebase review imports a local project folder or selected files, excluding generated output and detected credential material. A visible, ten-rule repository checklist explains gaps across documentation, testing, maintainability, risk patterns and delivery. Its formula and unassessed items are explicit; it is not a validated overall readiness score. Selected source chunks can be reviewed by Firebase AI Logic. Every AI issue must cite a matching source excerpt and line range, explain the concern, suggest a fix and propose a test. Builders can mark findings actionable or dismiss them with a note, then export a scoped report. No source code or tests are executed, and runtime correctness/performance are not measured.

ProofPack turns pasted or imported project descriptions into proposed checkable claims. Builders edit and select those claims, then link stable-ID evidence: test logs, code excerpts, notes, and JPG/PNG screenshots. AI suggests supported, contradicted, or needs evidence, with referenced evidence IDs, reasoning, limitations, missing proof, narrower wording, and a concrete next test.

A human can accept or override each suggestion with a note. Changes to claims or linked evidence invalidate affected findings. Reviews persist in this browser, and Markdown/JSON exports retain the claim/evidence relationship and human decisions. The labelled sample contains fictional artifacts and no pre-generated AI verdicts.

## How we built it

I continued an existing React/Vite scaffold into a code and evidence review workspace. Firebase AI Logic is called at runtime for source review, extraction and evidence review. Schema-constrained outputs are independently validated against stable chunk/claim IDs, exact source excerpts/line ranges and linked evidence IDs. Source imports and checklist computation run locally; source AI requests use line-aware bounded chunks and explicit coverage. Screenshot pixels in claim review are sent as inline image parts with bounded dimensions and attachment counts.

The SDK is configured for device-preferred inference with cloud fallback, device-only, and explicit cloud-only testing. Device initialization starts from user interaction. Cloud-enabled operations require session consent before project content is sent. Actual processing source is read from the SDK; missing metadata is displayed as unknown. App Check uses reCAPTCHA Enterprise, with development-only debug support. IndexedDB stores the review locally.

## Challenges we ran into

The hardest product boundary was separating “supplied evidence suggests” from “independently verified.” A source excerpt or screenshot does not prove every environment works. We made limitations visible and kept human judgment explicit. Stable IDs and invalidation rules also matter: editing evidence must not leave an old accepted verdict appearing current.

## Accomplishments that we're proud of

We built a connected workflow from source import to evidence-linked reports, with human decision notes, persistence, screenshot attachments, and strict result/reference validation. The app distinguishes a processing preference from the actual processing source and does not invent successful reviews when Firebase is unconfigured.

## What we learned

Review trust comes from boundaries and traceability: narrow claims, specific evidence, explicit processing choices, validated references, and visible human decisions. On-device availability varies, so hybrid design needs clear failure states and a real device-only option.

## What's next for ProofPack

JSON backup import, richer evidence version history, and optional repository/test-system imports with explicit scope. We would evaluate claim quality with a curated benchmark before making accuracy claims or automating release decisions.

## Built with

JavaScript, React, Vite, Firebase, Firebase AI Logic, Firebase App Check, Firebase Hosting, Gemini, IndexedDB, CSS.

Firebase Hosting deployment succeeded. Do not tag Firestore or Authentication: neither is used.

## Main technology requirement explanation

ProofPack imports and calls the Firebase AI Logic Web SDK at runtime through `getAI`, `getGenerativeModel`, `initializeDeviceModel`, and `generateContent`. Extraction and evidence review use structured output schemas. `PREFER_ON_DEVICE` attempts local inference and supports cloud fallback; `ONLY_ON_DEVICE` forbids cloud fallback; `ONLY_IN_CLOUD` exposes an explicit cloud test path. The app reads `response.inferenceSource` and validates results before applying them. Firebase App Check is integrated with a production attestation provider and development-only debug support. Consult VERIFICATION.md for the actual live paths demonstrated.

## Participant details confirmed November 29

Participant supplied: Individual; India; organization Vips-TC; project work began November 20, 2026 (11-20-26 for the form). This start date is during the submission period, so the new-project answer follows from it. Platform: Web / Chrome. The participant confirmed the stated eligibility requirements. Final personal attestations and submission terms remain for the participant to review on Devpost.

Video choice: participant's own English narration and public YouTube upload. No video URL exists yet.

## Links for the form

- Application: https://proofpack-36639.web.app
- Code: https://github.com/devlopingandroid/proofpack
- License: https://github.com/devlopingandroid/proofpack/blob/main/LICENSE
- Public demo video: pending participant recording/upload.
