# Getting started

[Documentation home](README.md) · [Forge](../../Readme.md)

## Requirements

- Node.js 22 or newer. Node.js 26+ enables the full-screen terminal UI (see the
  repository's `.nvmrc`); older supported versions use the plain readline UI.
- [Ollama](https://ollama.com) for local inference. A configured hosted model
  endpoint is an alternative; see [configuration](model-configuration.md).
- Git for source installation.

## Install from source

```sh
git clone https://github.com/building-for-fun/forgeAI.git
cd forgeAI
ollama pull qwen3:4b-instruct
./install.sh
```

The installer installs dependencies, links the global `forge` command,
creates `~/.forge/.env` if missing and attempts to build the tuned model.

## Install a released package

Forge releases provide a versioned tarball on
[GitHub Releases](https://github.com/building-for-fun/forgeAI/releases).
Download the desired `.tgz` asset and install its actual local path:

```sh
npm install -g ./building-for-fun-forge-0.5.0.tgz
forge --version
```

Replace the example filename with the asset you downloaded. If you previously
installed Forge with `npm link`, unlink that installation before switching
to the package if the executable conflicts.

GitHub Packages is also supported. It requires scope registry configuration
and authentication; see [distribution instructions](../releasing.md#github-packages-permissions).
Automated publishing to npmjs.com is not enabled.

## Set up a local model

Start Ollama, then:

```sh
ollama pull qwen3:4b-instruct
forge setup
forge doctor
```

When using a repository checkout, you can build the model manually instead:

```sh
ollama pull qwen3:4b-instruct
ollama create forge-fast -f ollama/Modelfile.fast
ollama show --modelfile forge-fast
```

## First session

From a project folder:

```sh
forge
forge --repl
forge "Explain this project"
forge --profile general -p "Summarize the notes in this directory"
```

Start with a read-only request. The coding profile is the default. The general
profile is for document-oriented tasks. See [using Forge](usage.md) for details.

## Troubleshooting

- `forge doctor` checks Node, model server, configuration, sandbox and tools.
  It exits with status 1 on reported problems.
- `forge setup` (re)builds `forge-fast`. Check that Ollama is running and the
  base model is available if setup fails.
- `forge --repl` (or `FORGE_UI=repl`) selects the plain terminal UI.
- Run `forge --help` for CLI help and `/help` for interactive commands.
- See [configuration](model-configuration.md) for model/context settings and
  [safety](../safety.md) for permission or sandbox errors.

## Uninstall

For a source-linked installation, run `npm unlink -g @building-for-fun/forge`.
For a globally installed released package, run
`npm uninstall -g @building-for-fun/forge`.
These commands do not remove your personal settings or downloaded models.
