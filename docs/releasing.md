# Releasing Forge

Forge has three independent distribution destinations after the CI matrix
and package build pass:

- npmjs.com (@building-for-fun/forge), using npm trusted publishing;
- GitHub Packages (npm.pkg.github.com), using the repository's GITHUB_TOKEN;
- GitHub Releases, containing the same .tgz artifact.

The release workflow runs when a stable version tag is pushed. It may also
be manually run against an existing tag. A push to main alone does not release.
The tag must exactly match package.json (vMAJOR.MINOR.PATCH).

## Prepare npm trusted publishing

On npmjs.com, the account or organization that owns the package needs to
configure a trusted publisher for:

- Owner: building-for-fun
- Repository: forgeAI
- Workflow filename: release.yml
- Environment: none (unless the workflow is later configured to use one)
- Allow direct npm publish.

If the package has never been created on npmjs.com, an appropriately authorized
package owner may need to publish the first version manually. Do not store
credentials in the repository. npm publication is independent of the GitHub
Packages and GitHub Release jobs.

GitHub Packages publication uses the repository token with packages:write.
Organization package-creation policy and package-to-repository access must
allow it. After the first publish, check package visibility in GitHub package
settings; packages may initially be private. GitHub Packages installation
requires authentication; use npmjs.com for ordinary public npm installs.

## Cut a release

First merge and verify the intended changes on main. Choose a version not
already published to either registry (do not overwrite an existing version).

```sh
git switch main
git pull --ff-only origin main
npm ci
npm run check
# If package.json does not already contain the intended version:
npm version patch
# npm version creates a corresponding commit and tag by default.
git push origin main
git push origin "v$(node -p "require('./package.json').version")"
```

If package.json already contains an unused release version, create the matching
tag instead (e.g. git tag v0.1.0; git push origin v0.1.0).

Review the Forge Release workflow in GitHub Actions. Each publish job consumes
the exact validated tarball. A registry authentication failure does not suppress
the GitHub Release artifact or the other registry publication. Duplicate package
versions cannot be overwritten; if a publish fails, inspect the individual
job before retrying. An existing GitHub Release is not overwritten.

GitHub Packages clients need scope routing and authentication:

```ini
@building-for-fun:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Use a suitable GitHub token supplied through the environment, not a literal
secret in .npmrc. Then run npm install -g @building-for-fun/forge.
