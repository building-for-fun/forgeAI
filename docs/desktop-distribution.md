# Forge Desktop distribution roadmap

Forge will maintain one cross-platform desktop application, with the CLI and
desktop sharing the same agent/runtime. The development preview lives in
[desktop](../desktop/README.md). No installer or cask is published yet.

## Target matrix

| OS | Webview | Installer targets |
|---|---|---|
| macOS (Apple Silicon and Intel) | WKWebView | signed/notarized .app and .dmg |
| Windows (x64 initially; ARM64 later if validated) | WebView2 | signed .msi or NSIS .exe |
| Linux (x64 initially; ARM64 later if validated) | WebKitGTK | .deb and AppImage |

Use Tauri native platform builders rather than require Electron.
Measure cold start, memory, model latency and resource use on real hardware
before making size/performance claims. Ollama/model weights are not bundled.

## Release acceptance criteria

- End users must not install Rust, Cargo, Node.js, npm, Python or build tools to run Forge Desktop. Bundle the supported Forge runtime and any required application dependencies; handle OS-provided webview/library requirements through platform installers.
- Detect an existing Ollama installation or support a guided, explicit installation flow. Model downloads are opt-in, hardware-aware and managed through the GUI. No model weights in application installers.
- Validate clean-machine installation, launch, local inference, cancellation and upgrades on each supported OS/architecture before advertising an installer. The development preview is not a standalone build.

## Packaging milestones

- [x] Separate path-filtered native desktop CI workflow for macOS, Windows and Linux.
- [ ] Native dev and offline tests on macOS, Windows and Linux, including Intel
  macOS where supported by the toolchain; commit resolved npm/Cargo lockfiles.
- [ ] Build Forge's Node runtime as a self-contained, versioned sidecar or bundle
  a supported Node binary and runtime dependencies for each architecture.
  Replace the source-checkout path with the packaged resource path. Exercise
  the same streaming protocol, permissions, cancellation and session isolation.
- [ ] Add signed native installers; macOS Developer ID signing/notarization and
  Windows signing credentials must be configured separately. Test clean installs
  without an existing Forge or Node installation.
- [ ] Publish immutable release assets and SHA-256 checksums to GitHub Releases
  alongside the CLI artifact, keeping the desktop build optional and
  independent of the npm package. No model weights or secrets in the artifact.
- [ ] Add version-specific installation, update, uninstall and compatibility
  docs; put release signing/verification into native CI.

Refer to [Tauri distribution](https://v2.tauri.app/distribute/) for platform
bundling details.

## Homebrew cask (future)

Homebrew already has an unrelated [forge formula](https://formulae.brew.sh/formula/forge)
(ArrayFire). Do not overwrite or confuse it with Forge AI. The fully qualified
cask token is our first goal; short names depend on tap trust, name collision
rules and Homebrew acceptance.

Create a separate public GitHub repository, **building-for-fun/homebrew-forge**,
once signed DMGs exist. Put the cask in Casks/forge.rb and use architecture
specific asset URLs and exact SHA-256 digests from immutable GitHub releases.
For instance, target these future commands:

```sh
brew tap building-for-fun/forge
brew install --cask building-for-fun/forge/forge
brew upgrade --cask building-for-fun/forge/forge
```

The cask should install Forge.app into Applications, not overwrite a user's
existing forge CLI binary. Use brew audit --cask and brew style, and test both
the Intel and Apple Silicon DMGs. Only generate the Ruby cask after real
artifact names, versions, checksums and signature/notarization verification
are available. Do not use placeholder checksums or disable Gatekeeper.

Later we can seek inclusion in the official Homebrew cask repository if project
eligibility and naming permit, or maintain our own tap. A short
brew install --cask forge command is an aspiration, not yet available.
See [Homebrew taps](https://docs.brew.sh/Taps) and
[checksum requirements](https://docs.brew.sh/Checksum-Requirements).
