# Third-party notices

This project is distributed under GPL-3.0 because it bundles/uses cubing.js.
The full GPL text is in `LICENSE`.

## Runtime bundles

- `web/vendor/cubing/` — **cubing.js** by Lucas Garron and contributors.
  - Upstream: https://github.com/cubing/cubing.js
  - License: GPL-3.0 (see upstream `LICENSE-GPL.md`).
  - The bundle also contains third-party components (for example min2phase
    and comlink), whose notices/licenses are kept in the vendored files or
    their upstream repositories.
- `web/vendor/three/` — **three.js**.
  - Upstream: https://github.com/mrdoob/three.js
  - License: MIT.
- `web/vendor/algSpeed.js` — **algSpeed** by trangium.
  - Upstream: https://github.com/trangium/algSpeed
  - License: MIT (as noted in `web/app.mjs`).

## Data

`data/` and `web/public/*.json` contain compiled formula tables and
reconstruction/regression data derived from third-party sources, including
ZBLL / ZBLS sheets and community reconstruction datasets. Their redistribution
terms must be checked with the original sources before publishing this project
or its data files. The repository does not grant additional rights to that
third-party data.

## Research code not included

The original checkout also contained research material such as `spike/` and
`resorce/` (third-party trainers, raw spreadsheets/docx files, scraped
reconstructions). Those directories are intentionally not part of the published
package; they may carry separate licenses and are not covered by this project's
LICENSE.
