# Veiled SDK release matrix

| SDK | Artifact | Distribution | Credential | Verification |
| --- | --- | --- | --- | --- |
| JavaScript | `@veiled-org/js` npm package | npm | `NPM_TOKEN` or trusted publishing | `npm ci && npm test && npm run build` |
| Python | `veiled.py` wheel and sdist | PyPI | Trusted publishing | `uv run mypy && uv run pytest && uv build` |
| Rust | `veiled-rs` crate | crates.io | `CARGO_REGISTRY_TOKEN` | `cargo test --locked && cargo package --locked` |
| .NET | `Veiled.Net` and `Veiled.Net.DiscordCompat` NuGet packages | NuGet and GitHub Releases | `NUGET_API_KEY` | `dotnet build -warnaserror && dotnet test && dotnet pack` |
| Java | JAR, sources JAR, and Javadoc JAR | GitHub Releases | `GITHUB_TOKEN` | `mvn -B -ntp clean package` |
| Go | Source archive | GitHub Releases | `GITHUB_TOKEN` | `go vet ./... && go build ./... && go test -race ./...` |
| C++ | Source archive | GitHub Releases | `GITHUB_TOKEN` | `cmake --build build && ctest --test-dir build` |
| C | Source archive | GitHub Releases | `GITHUB_TOKEN` | `cmake --build build && ctest --test-dir build` |
| PHP | Source archive | GitHub Releases | `GITHUB_TOKEN` | `php -l` for every PHP file and `php tests/ConformanceTest.php` |
| Ruby | Gem and source release | RubyGems and GitHub Releases | `RUBYGEMS_API_KEY` | `ruby -cw` and `ruby -Ilib -Itest -e 'Dir["test/**/*_test.rb"].each { |f| require_relative f }'` |
| Kotlin | JAR and source release | GitHub Releases | `GITHUB_TOKEN` | `gradle clean build --no-daemon` |
| Elixir | Source archive | GitHub Releases | `GITHUB_TOKEN` | `mix compile --warnings-as-errors && mix test` |

Every release must be created from a version tag, attach the declared artifacts, and retain the successful CI run for the tagged commit.

Shared CI runs live REST smoke contracts for each SDK. Go additionally exercises compressed Gateway identify, heartbeat acknowledgement and resume. Full Gateway, interaction, voice, migration and endpoint parity require additional tests.
