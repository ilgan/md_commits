# Third-party notices

The packaged extension includes runtime dependencies whose licenses are
recorded here. The authoritative license texts are supplied in each dependency
package and in the installed npm dependency tree.

| Package | Version | License |
| --- | --- | --- |
| `@octokit/rest` and Octokit dependencies | 22.0.1 and locked transitive versions | MIT, with `before-after-hook` under Apache-2.0 |
| `diff` | 9.0.0 | BSD-3-Clause |
| `markdown-it` | 15.0.3 | MIT |
| `argparse` | 3.0.4 | PSF-2.0 |
| `entities`, `linkify-it`, `mdurl`, `punycode.js`, `uc.micro` | locked versions | MIT or BSD-2-Clause as declared by each package |
| `json-with-bigint` | 3.5.13 | MIT |
| `content-type` | 3.0.0 | MIT |
| `universal-user-agent` | 7.0.3 | ISC |

Build-time, test, and packaging dependencies are not bundled as extension
runtime dependencies. Their licenses remain governed by the dependency
packages and `package-lock.json`.

Run `npm run test:package` and inspect the resulting VSIX before release.
Additional attribution must be added if the dependency graph or bundling
changes.
