# Changelog

## Unreleased
- Dependencies updated to the latest versions, including majors: undici 8 (fixes the audited
  vulnerabilities), better-sqlite3 13, dotenv 18, ejs 7, stripe 23, TypeScript 7.
- Removed fast-xml-parser: replaced by an in-house tested YouTube feed parser.
- Minimum Node.js raised to 26 (`.nvmrc`, CI).
- `tsconfig.json` migrated for TypeScript 7.
- Added CI workflow (actions pinned by SHA), proprietary LICENSE, SPEC.md, docs.
