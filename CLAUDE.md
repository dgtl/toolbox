# Notes for Claude
- Edit only files in `dev/`, then run `python3 dev/build.py` to regenerate `src/index.js`. Commit both.
- Bump `dev/VERSION` with every user-visible change (service worker cache name `tb-v<N>`).
- Inline scripts/styles need `nonce="__NONCE__"`; CSP forbids inline `style=""` attributes in markup — set styles from JS.
- Before pushing, load the page in headless Chrome at phone width and check the tools still work.
- Pushing to `main` deploys to production (tools.southbayca.org and pg.southbayca.org).
