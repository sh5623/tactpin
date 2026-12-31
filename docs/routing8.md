# Sharing a startup command across profiles

Use this option when a host such as Orca copies the default Claude settings to managed accounts. Each local profile retains its own registration. The same launcher finds the active profile at runtime, so copying settings to a new account conveys no Tactpin access. The launcher runs only on the device with the installed engine and matching registration.

## Before linking

1. Confirm which account the host will use. Run the matching command **in that account's terminal** to identify its profile directory. A system shell may have a different environment.

   ```sh
   # Claude
   printf '%s\n' "${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
   # Codex
   printf '%s\n' "${CODEX_HOME:-$HOME/.codex}"
   ```

2. Verify the resulting absolute path is the real profile directory. A terminal with a missing override selects the default profile. Use a separate registration ID for each profile and keep private settings outside Git. Include only trusted projects. If a host shares a plugin cache, review the resolved plugin directory with the owner and list that real directory explicitly in `pluginRoots`.
3. Back up host settings and check existing startup providers. An enabled competing provider can block a connection. Preserve the current setup until the owner chooses a cutover. Follow the [installation guide](../INSTALL.md#route-several-projects-through-one-hook) for preview and confirmation.

## Enroll each profile

Create the work IDs first. Preview `connect` with a request such as the one below.

```json
{
  "id": "writer-profile",
  "host": "claude",
  "delivery": "hook",
  "sharedLauncher": true,
  "path": "/absolute/profile",
  "works": ["orders", "events"],
  "roles": ["read"],
  "projects": ["/absolute/shop", "/absolute/calendar"],
  "projectWorks": {
    "/absolute/shop": "orders",
    "/absolute/calendar": "events"
  },
  "linkedWorktrees": true,
  "pluginRoots": ["/absolute/shared/plugins"]
}
```

The optional `linkedWorktrees` setting includes genuine Git worktrees under the same common Git directory, including future ones. Omit it unless all such checkouts are trusted. For an independent profile without a shared cache, omit `pluginRoots`. It is specific to Claude.

For a synchronized group, enroll the default profile and each intended managed account with `sharedLauncher:true` using the same installed version. Update the ID and path for each request. Grant only the work IDs and projects each account needs. The shared command invokes the installed `dispatch.mjs`. Each profile has its own local link and a distinct private generation. If the exact command is already present in a copied profile, the preview shows `settingsAction: "reuse"`. Explicitly confirm the registration before expecting delivery. The engine rejects duplicate registrations for one host and profile.

Use the registered profile's actual working directory for scoped CLI and MCP calls. For an MCP server launched outside the intended checkout, provide a separate single-work manual connection. A work ID in a request cannot switch a checkout's assigned work.

## Check a route

Run the owner command `probe` with the installed runtime, supplying the ID of an enrolled profile and the exact directory to check. Replace the example paths before running it.

```sh
printf '%s\n' '{"id":"writer-profile","cwd":"/absolute/shop/src"}' | node "$engine" probe
```

- `routes` describes the registered project roots. The overall `partial` status means at least one root works and at least one is blocked.
- `checkout` checks the requested path against that registration, including a linked worktree or nested project. An issue only in that checkout can leave the root healthy. Check the actual worktree separately.
- `hook-conflict`, `hooks-disabled`, `project-changed` and `project-missing-or-unsafe` call for review of the affected route. A broken profile, missing dispatcher, unreadable settings or missing local link may block the entire profile. Inspect the active host and its path before changing anything.
- A probe examines a selected registration. It checks the [Claude hook settings](https://code.claude.com/docs/en/hooks) visible in the profile, project and local JSON, including `disableAllHooks`. Host policies, temporary launch settings and the active profile can affect actual delivery. Verify a real new session after account changes, app restarts and settings synchronization. Compare the delivered work and revision to the probe. A recorded output means the hook produced text. Acknowledgment and verification are separate steps.

## Disconnect

Preview `disconnect` for the selected ID. Disconnect managed profiles before the default profile for the simplest cleanup. An exact inherited command stays in the host configuration when its local grant is removed. When another enrolled Claude account still relies on the default command, removing the default registration keeps that command available for subsequent synchronization. The preview shows `settingsAction: "preserve"` in both cases. A remaining command is dormant for the revoked account. After all accounts are disconnected, check settings for a dormant command before removing only its exact hook groups. Keep other hooks and subsequent edits intact.

Tactpin never silently repairs missing settings. If a profile loses its launcher, review the settings, revoke the affected registration and reconnect with a fresh preview. Verify the new generation before resuming work.
