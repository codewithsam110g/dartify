# Release and rollback

**When:** cutting a version of `dart_bindgen` for npm, or withdrawing one. Written for `1.0.0` (`CA-24`).

**Who:** the user. Publishing, tagging and deprecating change public state, so every step marked *external* needs the
user's own yes in the session that runs it; a planner, implementer or helper prepares everything up to that step and
stops.

**Prerequisites**

- A release pull request from `dev` is merged into `main` by the user (D-37) and `main` is checked out clean.
- The full gate passes on that commit, including `pnpm test:stress` (`docs/process.md`).
- `package.json` `version` and the CHANGELOG heading name the version; the CHANGELOG entry has its date.
- `npm whoami` shows an account with publish rights to `dart_bindgen`.

**Steps**

1. Build and inspect what will ship: `pnpm build && npm pack --dry-run`. The tarball lists `dist/` (`cli.js` and its
   chunks), `package.json`, `README.md`, `LICENSE` and nothing from `src/`, `test/` or `def_files/` (six files, about
   450 kB unpacked, at `1.0.0`).
2. Smoke-test the packed tarball outside the repository:
   ```sh
   npm pack && mkdir -p /tmp/dbg && cd /tmp/dbg && npm init -y && npm install <repo>/dart_bindgen-<version>.tgz
   npx dart_bindgen -d <repo>/def_files/h3/h3.d.ts -o out && ls out
   ```
3. *External.* Publish to the `next` dist-tag first, so `npm install dart_bindgen` keeps resolving to the previous
   version: `npm publish --tag next`.
4. Verify: `npm view dart_bindgen dist-tags` shows `next: <version>`; repeat step 2 with
   `npm install dart_bindgen@next`.
5. *External.* Promote when satisfied: `npm dist-tag add dart_bindgen@<version> latest`.
6. *External.* Tag the release commit and push the tag: `git tag v<version> && git push origin v<version>`.

**Verify:** `npm view dart_bindgen version` prints the new version; `npx dart_bindgen@latest --version` matches.

**Undo (rollback)**

- Before step 5 nothing changes for users: leave `next` in place or point it back with
  `npm dist-tag add dart_bindgen@<previous> next`.
- After step 5, *external:* `npm dist-tag add dart_bindgen@<previous> latest`, then
  `npm deprecate dart_bindgen@<version> "<reason>; use <previous>"`. npm does not allow republishing a version
  number, so the fix ships as the next patch version.
- `npm unpublish` is a last resort (only within 72 hours and only if nothing depends on the version); prefer
  deprecation.
- Users roll back with `npm install dart_bindgen@<previous>` and regenerate; see the CHANGELOG's upgrade notes.
