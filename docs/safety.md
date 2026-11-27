# Safety

Forge treats the model as untrusted. Four layers apply to every tool call, in this order:

1. **Rules**: deny / ask / allow patterns (built-in plus yours).
2. **Approval**: writes need a yes unless a rule, trust, `/yolo` or an "always" grant allows them.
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

### Built-in rules

- **Always denied:** `sudo`/`su`/`doas`, `mkfs`/`shutdown`/`reboot`, recursive `rm`/`chmod`/`chown` on `/`, `~`, `*`, `.`/`..` or anything outside the project, edits outside the project, edits to `.git/`.
- **Always ask** (even under `/yolo`; override with your own `allow`): `git push`, `git reset --hard`, `git clean`, recursive `rm`, `curl`/`wget`/`ssh`/`scp`/`rsync`/`nc`, `npm publish`/`login`/`install -g`, edits to sensitive files, `.forge/` and `.github/workflows/`.

A denied call returns "Blocked by permission rule" to the model so it picks another approach.

## Sandbox (macOS)

Commands from `run_command` and `bg_start` run under `sandbox-exec`:

- file writes only inside the project, temp dirs, and `~/.npm` / `~/.cache` / `~/Library/Caches`
- reads of `~/.ssh` (except for `git`/`ssh`), `~/.aws`, `~/.gnupg`, `~/.kube`, `~/.docker`, `~/.config/gh|gcloud`, `~/.azure` are blocked

| `FORGE_SANDBOX` | Effect |
|---|---|
| unset / `on` | write + credential confinement |
| `strict` | also blocks all network access |
| `0` / `off` | disabled |

On other platforms commands run unsandboxed (no Linux/Windows sandbox yet). The model's tools are separately confined to the project directory, and secret-like environment variables are stripped from child processes (`FORGE_ALLOW_ENV` keeps some).

## Audit log

Every write-class call (commands, edits, commits, pushes, ...) is appended to `~/.forge/audit/<date>.jsonl`, including denied ones:

```json
{"ts":"2026-11-28T…","cwd":"/proj","tool":"run_command","target":"npm run build","decision":"allowed","via":"user","status":"success","durationMs":4210}
```

`via` is one of `rule-allow`, `rule-deny`, `policy-deny`, `auto`, `yolo`, `grant`, `user`, `user-always`, `user-deny`. Targets are redacted for secrets and clipped to 400 chars. Disable with `FORGE_AUDIT=0`.

```bash
jq -c 'select(.decision=="denied")' ~/.forge/audit/*.jsonl
```
