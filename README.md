# Grove Studio

Grove Studio builds process trees. Grove Field walks them on the job and writes the notes.

A step can ask a question, branch, add a line to the finished notes, copy that line to the clipboard for a form, name form fields to fill, or take a photo saved to the camera roll under the step’s name. Different jobs live in different trees. Every walk is timed from start to finish.

## What it does

- **Process trees for real work** — each profile is its own tree, with steps, branches, and finish points.
- **Guided step design** — instructions, fields, note lines, clipboard lines, and form-fill mappings.
- **Branching workflows** — route the walk based on what happens on the job.
- **Dynamic tokens** — use values like `{{ticket}}`, `{{customer}}`, `{{date}}`, `{{time}}`, and `{{elapsed}}`.
- **FieldKit handoff support** — map fields to FieldKit ticket values (ticket number, customer, email, phone, title, description).
- **Photo capture prompts** — ask for a photo and name it using step/field values.
- **Walk the form** — choose which values are copied one at a time in the right order.
- **Cable sync** — sync trees to a phone over USB/cable workflow; finished walks/notes can come back to Studio.
- **Runs/history** — finished walks return with timings and collected values.
- **Local-first** — Studio keeps its library in the app data folder.

## Screenshot

![Grove Studio](screenshots/grove-studio.png)

## Run (development)

```bash
npm install
npm run studio
```

## Build

```bash
npm run build
npm run appimage
```

The AppImage build is configured for Linux in `apps/studio/package.json`.

## Project layout

- `apps/studio/` — Electron + Vite/Preact desktop app
- `apps/field/` — Grove Field web app bundled/synced by Studio for field use
- `packages/core/` — shared Grove core logic
- `scripts/` — dev/build helper scripts

## Notes

- This repo contains the Grove Studio desktop source and the Grove Field source it bundles.
- Android packaging scripts may live in the original monorepo; this repo focuses on Studio + Field source.

## License

See repository history / project files for license details.
