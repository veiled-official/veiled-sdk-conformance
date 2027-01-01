# Public release procedure

This procedure prepares public artifacts from the reviewed SDK release PRs. No registry publication is implied by a green pull request.

## Preflight

Run `node test/release-preflight.mjs` with an authenticated GitHub CLI before reviewing candidates. It compares all open SDK PR heads with the pinned commits, checks reported CI and merge conflicts, and detects existing version tags. It exits nonzero on errors. It also lists required credential names visible at repository scope. Unlisted names remain unverified because organization-level secrets may be inherited. This check does not validate token permissions or authorize a release. Python requires a trusted publisher configured on PyPI, and PHP requires Packagist registration.

## Before releasing

1. Review and merge each SDK PR listed in [RELEASE_MATRIX.md](RELEASE_MATRIX.md). Record the resulting merge commits.
2. Update the immutable SHA pins in `test/sdk-matrix.json` and the release matrix, then require all conformance jobs to pass again. Review the exact commits that will be tagged.
3. Check registry ownership and configure credentials in GitHub Actions secrets or the authorized organization secrets available to each repository. Never paste credentials into source or logs.
4. Verify the target versions in `test/registry-targets.json` against each package manifest. Check existing registry versions before choosing a tag.

## Distribution and credentials

| SDK | Target | Required setup |
| --- | --- | --- |
| JavaScript | npm `@veiled-org/js` 2.1.1 | `NPM_TOKEN` with package publish access |
| Python | PyPI `veiled.py` 0.1.0a2 | Configure a PyPI trusted publisher for repository `veiled-official/veiled.py`, workflow `release.yml`, environment `pypi` |
| Rust | crates.io `veiled-rs` 0.1.0 | `CARGO_REGISTRY_TOKEN` |
| .NET | NuGet `Veiled.Net` and `Veiled.Net.DiscordCompat` 1.0.0 | `NUGET_API_KEY` scoped to both packages |
| Java | Maven Central `lol.veiled:veiled-java` 1.0.0 | Verified namespace and four Maven/GPG secrets below |
| Go | Go module 0.1.0 | Versioned Git tag, GitHub release workflow |
| C++ | GitHub release 0.1.0 | GitHub Actions contents write permission |
| C | GitHub release 0.1.0 | GitHub Actions contents write permission |
| PHP | Packagist `veiled-official/veiled-php` 0.1.0 | Register the GitHub repository on Packagist and enable its GitHub hook |
| Ruby | RubyGems `veiled` 0.2.0 | `RUBYGEMS_API_KEY` |
| Kotlin | Maven Central `lol.veiled:veiled-kt` 1.0.0 | Verified namespace and four Maven/GPG secrets below |
| Elixir | Hex `veiled` 0.2.0 | `HEX_API_KEY` with package publication rights |

Java and Kotlin require `MAVEN_CENTRAL_USERNAME`, `MAVEN_CENTRAL_PASSWORD`, `MAVEN_GPG_PRIVATE_KEY` and `MAVEN_GPG_PASSPHRASE`. The username and password are a Central Portal user token. Use the signing key authorized for the namespace.

## Developer guide hosting

The JS and Python guide sites were reachable at the last audit. The other ten SDK repositories contain static `docs/` guides, but their GitHub Pages endpoints returned 404 and the Pages API returned 404. An administrator must enable Pages with GitHub Actions as the source for each repository before running its Guide workflow on the reviewed default-branch commit. Verify the workflow and the public URL after deployment. Until then, link to the repository's `docs/` directory.

The affected repositories are `veiled.rs`, `Veiled.Net`, `veiled-java`, `veiled.go`, `veiled.cpp`, `veiled.c`, `veiled-php`, `veiled.rb`, `veiled.kt` and `veiled_ex`. Do not assume a successful SDK CI run published its guide.

## Publish and verify

For JavaScript and Python, create and publish a GitHub Release with the matching `vVERSION` tag on the reviewed commit. Their workflows listen for the release publication event. For the other SDKs, push the matching tag on the reviewed commit and monitor the tag-triggered workflow. The Go and PHP version tags also determine module and Composer versions. Avoid creating duplicate releases while a workflow is running.

A release created with a repository's `GITHUB_TOKEN` generally does not trigger another workflow. Publish the JS/Python release through an authorized user or an appropriately scoped GitHub App token when the published event must start the registry workflow.

After each workflow completes, run `node test/verify-registry.mjs` from this repository. The command exits nonzero until every planned public coordinate is verified. Registry propagation can take time. Investigate errors before retrying a publish, since many registries prohibit overwriting a version. Verify clean installs from the intended registry and retain workflow logs and artifact checksums. Pre-release CI consumes locally built candidate distributions; it cannot prove that a public registry serves the same artifact. For npm, PyPI, Cargo, Go, NuGet, Maven, RubyGems, Composer and Hex, run `node test/verify-public-install.mjs SDK` after publishing, using the SDK identifier from `test/registry-targets.json`. This requires the corresponding language toolchain. The verifier uses temporary directories and resolves exact versions from public registries. Native GitHub release archives and editor extensions require the separate checks below.

Veiled Presence 0.1.3 is distributed separately through GitHub Releases, VS Code Marketplace and Open VSX. Its publishing workflow uses `VSCE_PAT` and `OVSX_PAT` for subsequent versions. Verify both listings and install the VSIX in a supported editor after release.

See [Packagist setup](https://packagist.org/about) for registration and webhook configuration.

For C/C++ releases, download the versioned archive and SHA256SUMS.txt from GitHub, verify the checksum, extract into a temporary prefix, and compile a consumer with find_package(veiled CONFIG REQUIRED). For Presence, install the versioned extension in an isolated editor profile and verify its listed version.

## Review-only release plans

Run `node test/release-plan.mjs [SDK]` after merging and repinning the reviewed
merge commits. The command only prints proposed commands and never executes them.
It refuses open PRs, unpinned merge commits, changed default-branch heads and
existing tags. Re-run conformance CI and confirm registry credentials and ownership
before manually executing any printed command. These commands publish publicly
and require explicit release approval. The planner does not verify credentials,
registry availability, CI completion or package contents. Run the preflight and
registry checks separately. The tag push uses a lightweight tag.

For tag-based releases, replace `<SDK_CHECKOUT>` with a local clone of that
SDK repository. Run the printed fetch step before the push step so the reviewed
commit exists locally. The planner does not execute either step.

After publishing and merging the conformance repository, run the **Verify public
SDK installations** GitHub Actions workflow from the reviewed default branch.
It installs each exact target from its public distribution in a clean temporary
directory on Linux. The workflow also runs weekly and will fail until the
planned versions are available. Presence is verified separately using the editor
installation commands above. Check the run for each SDK before announcing it.

## Guide verification

Run `node test/verify-guides.mjs` to check the public guide URLs and page titles
for all twelve SDKs. The command exits nonzero for missing or unexpected pages.
The last audit found two available guides and ten missing Pages deployments.
Enable GitHub Actions Pages hosting and run each repository's Guide workflow
after the reviewed changes reach its default branch, then repeat the check.
