# Safety

Forge treats the model as untrusted. Four layers apply to every tool call, in this order:

1. **Rules**: deny / ask / allow patterns (built-in plus yours).
2. **Approval**: writes need a yes unless a rule, trust, `/yolo` or an "always" grant allows them. The prompt shows a colored diff for edits. For commands, press `E` to change the command; the edited version is checked against deny rules and hooks and shown again before it runs.
3. **Sandbox**: shell commands run in an OS sandbox (macOS).
4. **Audit log**: every write-class call is recorded.

## Rules

Put them in `~/.forge/settings.json` (all projects) or `<project>/.forge/settings.json`:

```json
{
  "permissions": {
    "allow": ["Bash(npm run build:*)", "Edit(src/**)"],
    "ask":   ["Edit(package.json)", "Bash(git push:*)"],
    "deny":  ["Bash(curl:*)", "Edit(migrations/**)", "Read(.env*)"]
  }
}
```

| Pattern | Matches |
|---|---|
| `Bash(npm test:*)` | `npm test` and anything after it (`:*` = prefix match on word boundary) |
| `Bash(git commit *)` | `*` wildcards inside a command |
| `Edit(src/**)` | `create_file`, `edit_file`, `multi_edit_file`, `delete_file` on matching project-relative paths |
| `Edit(.env*)` | no slash = matches the file name in any directory |
| `Read(secrets/**)` | `read_file` |
| `WebFetch(domain:example.com)` | `web_fetch` to that host |
| `git_push` | any tool, by name |

Precedence: **deny > ask > allow**. A deny rule wins even under `/yolo`; an ask rule forces a prompt even under `/yolo` or an earlier "always allow".

Project rules can always *tighten* (deny/ask). `allow` rules from a project are ignored until you trust the project, so a cloned repo cannot grant itself permissions.

### Managing rules

```bash
forge rules                                   # list built-in, user and project rules
forge rules add deny "Edit(migrations/**)"    # saved to ~/.forge/settings.json
forge rules add ask "Bash(git push:*)" --project   # saved to <project>/.forge/settings.json
forge rules rm "Edit(migrations/**)"
forge rules check bash "git push origin main" # what would happen? (bash|edit|read|web)
```

In the TUI: `/rules` lists them, `/rules check bash git push` explains a call.

### Built-in rules

- **Always denied:** `sudo`/`su`/`doas`, `mkfs`/`shutdown`/`reboot`, recursive `rm`/`chmod`/`chown` on `/`, `~`, `*`, `.`/`..` or anything outside the project, edits outside the project, edits to `.git/`.
- **Always ask** (even under `/yolo`; override with your own `allow`): `git push`, `git reset --hard`, `git clean`, recursive `rm`, `curl`/`wget`/`ssh`/`scp`/`rsync`/`nc`, `npm publish`/`login`/`install -g`, edits to sensitive files, `.forge/` and `.github/workflows/`.

A denied call returns "Blocked by permission rule" to the model so it picks another approach.

## Sandbox (macOS and Linux)

Everything Forge runs that can execute project code goes through the sandbox: `run_command`, `bg_start`, the automatic test run, and `diagnostics` (tsc, go vet, ...).

- file writes only inside the project, temp dirs, `~/.npm` and `~/.cache` (+ `~/Library/Caches` on macOS)
- credential directories are hidden: `~/.aws`, `~/.gnupg`, `~/.kube`, `~/.docker`, `~/.config/gh|gcloud`, `~/.azure`, and `~/.ssh` (except for `git`/`ssh`, which need it to push)

| Platform | Backend |
|---|---|
| macOS | `sandbox-exec` (Seatbelt), built in |
| Linux | [bubblewrap](https://github.com/containers/bubblewrap): `apt install bubblewrap` / `dnf install bubblewrap`; needs unprivileged user namespaces |
| Windows | none (run Forge in WSL2 or a container) |

The backend is probed once by actually running it, so an installed-but-unusable `bwrap` (e.g. in a locked-down container) is detected rather than breaking every command.

| Variable | Effect |
|---|---|
| `FORGE_SANDBOX` unset / `on` | write + credential confinement |
| `FORGE_SANDBOX=strict` | also blocks all network access (needs `CAP_NET_ADMIN` for bwrap in containers; if unavailable Forge warns and uses `on`) |
| `FORGE_SANDBOX=0` | disabled |
| `FORGE_SANDBOX_REQUIRED=1` | **fail closed**: refuse to run commands when no working sandbox exists (otherwise Forge warns once and runs unconfined) |

Hooks and stdio MCP servers run in the same sandbox by default (same mode, same `FORGE_SANDBOX_REQUIRED` behavior: if a sandbox is required but missing, a hook blocks the action and an MCP server fails to start). They also no longer see secret-like environment variables. A server or hook that needs to write elsewhere or read credentials can opt out per entry:

```json
{ "mcpServers": { "notes": { "command": "my-server", "sandbox": false } } }
{ "hooks": { "PostToolUse": [{ "command": "notify.sh", "sandbox": false }] } }
```

`/mcp` marks sandboxed servers. Remote (HTTP) MCP servers run elsewhere, so there is nothing to sandbox.

Not sandboxed: git tools. Tool access to files is separately confined to the project directory, and secret-like environment variables are stripped from child processes (`FORGE_ALLOW_ENV` keeps some).

## Audit log

Every write-class call (commands, edits, commits, pushes, ...) is appended to `~/.forge/audit/<date>.jsonl`, including denied ones:

```json
{"ts":"2026-11-28T…","cwd":"/proj","tool":"run_command","target":"npm run build","decision":"allowed","via":"user","status":"success","durationMs":4210}
```

`via` is one of `rule-allow`, `rule-deny`, `policy-deny`, `auto`, `yolo` (/yolo or headless `--yes`), `grant`, `user`, `user-always`, `user-deny`. Targets are redacted for secrets and clipped to 400 chars. Disable with `FORGE_AUDIT=0`.

View it with `forge audit` (this project, last 50), or in the TUI with `/audit`, `/audit denied`, `/audit <n>`:

```bash
forge audit --denied --since 7d     # what was blocked this week
forge audit --tool run_command -n 100
forge audit --all --json            # every project, machine-readable
```

Or query the raw files:

```bash
jq -c 'select(.decision=="denied")' ~/.forge/audit/*.jsonl
```
