# i18n Missing-Key Coverage and Remediation

Status: current · Applies to: `scripts/check-i18n-keys.js`, CI (`ci.yml` job `i18n-keys`, workflow `i18n-nightly.yml`), locale catalogs under `frontend/src/i18n/locales/`

Issue #865 made the i18n missing-key check block CI instead of warning.

## What the gate enforces

`scripts/check-i18n-keys.js` exits non-zero (failing the calling CI job) when:

1. **A referenced key is missing from the English catalog.** Static references
   are collected from every frontend source file: `t('key')`, `t("key")`,
   `t(\`key\`)`, `i18n.t('key')`, `<Trans i18nKey="key" />`, and constant maps
   that feed dynamic calls (`labelKey: 'status.refund.pending'`). A missing key
   is what makes an end user see the raw message id.
2. **A referenced key is missing from a full-parity locale.** `fr` and `es`
   mirror the English catalog key-for-key.
3. **A partial locale contains a foreign key.** `pt`, `tpi` and `ha` translate
   progressively and fall back to English at runtime; they must remain strict
   subsets of the English catalog.
4. **fr/es drift out of parity with en** for any key, referenced or not.
5. **In the nightly `--full` run only:** a dynamic key construction that
   cannot be resolved — `t(someVariable)` with no static key constants in the
   same file, or `t(\`prefix.${value}\`)` where the English catalog holds no
   key under `prefix.`.

## Modes

| Command | Where it runs | Scope |
| --- | --- | --- |
| `node scripts/check-i18n-keys.js` | `frontend` lint script | Static referenced-key validation across every frontend source file plus catalog parity. |
| `node scripts/check-i18n-keys.js --incremental --base origin/main` | CI job `i18n-keys` on every pull request | Only keys referenced by frontend source files changed against the base branch, plus the cheap catalog parity checks. |
| `node scripts/check-i18n-keys.js --full` | Nightly workflow `i18n-nightly.yml` and manual dispatch | Everything above plus dynamic key construction checks across the whole catalog. |

Parameterized key resolvers (`frontend/src/utils/errorMessages.js`,
`frontend/src/utils/paymentStatus.js`) receive their keys from callers; the
nightly run reports them as covered parameterized helpers because the calling
sites' keys are validated statically.

## Remediation workflow

1. Reproduce locally from the repository root:
   `node scripts/check-i18n-keys.js` (or add `--full` to reproduce a nightly
   failure). The output lists each missing key and the file that references it.
2. Add the key to the English catalog
   (`frontend/src/i18n/locales/en.js`). Use the English fallback text that the
   call site already passes to `t('key', 'Fallback text')` whenever one exists,
   so UI wording does not change.
3. Add the same key path to `fr.js` and `es.js` — those locales must stay in
   key-for-key parity with English. Provide the French and Spanish translation
   when you can; if the string is not yet translated, keeping the English text
   preserves current user-visible behaviour (i18next falls back to English for
   unpartial locales, but parity locales need the key present). Record the
   pending translation in your PR description so translators can follow up.
4. Never add keys to `pt.js`, `tpi.js` or `ha.js` that do not exist in the
   English catalog — a foreign key hides typos and fails the gate.
5. For a dynamic construction failure, replace the dynamic key with a static
   reference where possible, or declare the candidate keys as constants in the
   same file (`labelKey:` maps) / keep the template prefix (`status.payment.`)
   backed by catalog entries.
6. Re-run the script locally until it exits 0, then push — CI runs the same
   check in the `i18n-keys` job and through the frontend lint script.

## Regression coverage

`tests/issue-865-i18n-key-gating.test.js` asserts the gating contract: the
script fails on missing keys, supports `--incremental`/`--full`, performs
dynamic-key detection, CI wires the incremental gate into `ci-gate`, the
nightly workflow schedules the full run, and every statically referenced key
currently resolves in the English catalog with fr/es parity intact.
