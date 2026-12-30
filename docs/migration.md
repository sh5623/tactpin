# Move a personal Markdown library

[한국어 가이드](migration.ko.md) · [Enrollment and recovery](enrollment.md) · [Interview queues](interviews.md)

Keep a private backup of the source, the bot home, the scheduler and profiles. Pause competing writers. Start with an isolated trial. No command deletes the source or disables another provider. The receiving notes directory must be a dedicated local directory outside Git. The original wiki can be a Git checkout.

## Import the pages

Use a standalone space prepared by [init](../INSTALL.md). For an enrolled project replace `--space weekly` with `--agent claude --project "$project"` throughout. Every TOKEN below comes from the immediately preceding preview. Only proceed after owner approval.

```sh
cli="$HOME/.local/share/tactpin/releases/0.5.0/cli.mjs"
old="/absolute/path/to/wiki"
bot="/absolute/path/to/bot"
node "$cli" migrate --space weekly --from "$old" --area shop
node "$cli" migrate --space weekly --from "$old" --area shop --apply --confirm TOKEN
```

Review the exact pages, paths, sizes, digests, skipped items and warnings. The first import copies README.md and regular Markdown pages in areas, judgment, lessons, loops, inbox and evals into `knowledge/` under the owner's notes folder. Tactpin verifies copied bytes. Hidden metadata, bot state, profile settings, other roots and attachments stay outside the import. Reject links, nested repositories, invalid text and oversized pages. Review for secrets, absolute paths and embedded references before copying. Limits are 512 KiB per file, 64 MiB and 5,000 files overall.

By default no tools move. For a reviewed legacy toolbox, explicitly add `--include-tools` to both first-import commands to also transfer only tools/lint.mjs, context.mjs, usage.mjs and config.json under tools when present. Inspect the code before choosing this. Import never runs it. The source's private config.local.json is excluded. When a config.json exists and explicit `--bot-home` or `--code-root` paths are provided, a new local config is generated with those paths only. Check sync settings before putting private files here.

Subsequent spaces can each use a different area in this same library. Run `migrate --space support --area support` without `--from` and confirm the preview. Edit the new library directly. A second source import cannot silently overwrite it.

## Review the context

```sh
node "$cli" review-map --space weekly --common-lines 1-2 --lines 1
node "$cli" review-map --space weekly --common-lines 1-2 --lines 1 --confirm TOKEN
node "$cli" context --space weekly
```

The combined draft includes a shared map (areas/common.md if present), the selected area, and the local work note. Use `--common none` or `--common NAME` on migration. Line numbers count from one after leading YAML front matter on imported maps. Use `--common-lines`, `--lines` and `--note-lines` respectively for reviewed excerpts. Each accepts ordered ranges or `none`. Omitted ranges include the full body. Retain space for approved corrections under the 3,000-byte budget.

Tactpin resolves `{{BRAIN}}`, `{{BRAIN_NAME}}` and `{{HOME}}` locally. Supply `--code-root` and `--bot-home` for `{{CODE}}` and `{{BOT_HOME}}` on import or review. Inspect outgoing paths, recipients and text. Nothing new reaches startup until approved. Use status and review-map on each affected work ID after a change to shared notes.

## Connect and switch references

With a Git checkout, choose existing-bot setup first. With no Git, enable one standalone bot link using a transition preview. To change old paths in either case, add `--retarget --from "$old"` to both commands below. In project mode retargeting is the only purpose of this step. Standalone mode supports adding the skill alone. Restore an existing standalone link before changing it or attaching a Git checkout.

```sh
node "$cli" transition --space weekly --bot-home "$bot"
node "$cli" transition --space weekly --bot-home "$bot" --apply --confirm TOKEN
```

Retargeting is separate from copying or authorizing a queue. Review the bot SOUL.md and skills Markdown references, the private backup path and warnings about scripts, missing tools and unresolved paths. Executable scripts, credentials, memory, external schedules and plugin configuration remain owner-managed. The tool does not infer updated meaning from old prose. Do not rely on imported procedures without checking them.

Run a fresh handoff against the new map, inspect the exact work ID and verify the actual output. For [manual delivery](routing.md), keep the original provider until cutover. Switch to automatic delivery by disabling overlapping context in the previous host, disconnecting the manual registration and confirming a new setup. Stop the old sync before reconnecting. Reapprove the queue and replace the previous command. Do not remove the old location until all references, scripts and schedules have been audited.

## Roll back

Stop the scheduler or watcher and restore the original location first. Revoke queue access. Preview and confirm `transition --space weekly --bot-home "$bot" --restore`. Changed files are preserved and must be reconciled manually. Restore a scoped transition before disconnecting the enrolled project. A rollback only covers its listed files, leaving the copied library and the owner's new records intact.
