# RWHS TiDB release review handoff

This is a source-only candidate for `MAHESH549990/RWHS_website-`, branch `main`, based on commit `e993f271d65c5142a0960a2e52c3b24cd86db067`. It has not been deployed or tested against a real TiDB cluster. Review any changes since that commit before applying. Existing `catalog.js` and `style.css` remain required from the base repository.

## Local tests

```sh
npm ci
node --test bulk-import.test.cjs test.cjs
```

These tests generate synthetic workbooks and images in temporary folders. The endpoint test uses a local Express server and an in-memory database substitute. Tests do not connect to TiDB or an external service.

## Required input files

- `--zip` must be the previously reviewed selected-photo ZIP produced by the original archive export. It must include `Read Me.txt`, `Excel/Photo-register.xlsx`, worksheet `Photo register`, and the listed `Photos/` files. Columns in order are RECORD_ID, BLOCK, SITE, ACTIVITY, ORIGINAL_RECORDED_TIME, TARGET_DATETIME, CONVERSION_STATUS, METHOD_USED, ERROR_DETAILS, ZIP_OUTPUT_PATH, UPLOAD_NAME and AUDIT_MATCH.
- `--audit` must be the original audit workbook with an `Audit_Report` sheet and the same first ten headers. Record IDs must be unique.
- `--review` must be the separate review ZIP produced by `review.js`, containing `Excel/Review.xlsx` and its `Sequence` worksheet. Its first eight headers are Record ID, Block, Site, Activity, Planned date and time, Original recorded time, Decision and Reason. Every selected record must exist exactly once, be `Eligible`, have an empty reason, and agree on its block, site, activity, original time and planned time. The selected row must also be `Matched`, match the audit values and have conversion status `READY`.

The importer checks all records before sending any. It rejects duplicate record IDs, duplicate or unsafe ZIP paths, unlisted photos, identical photo file bytes, invalid images and images larger than 5 MiB. It does not find visually similar images encoded differently or cropped versions. It does not establish that a photo was edited correctly or that planned dates describe actual events. The selected ZIP notice and SHA-256 hashes of the selected ZIP, audit workbook and review ZIP are stored with every imported record and displayed in the gallery and exported ZIP.

The selection and review files must come from a trusted review process. The import endpoint trusts the authenticated caller's eligibility and provenance fields. A caller with the import token can forge those fields, and SHA-256 hashes identify files but do not authenticate their origin or prove the review is accurate. Restrict access to the endpoint, protect the import token and verify the source files independently. Disable the endpoint after import by removing `IMPORT_TOKEN` and redeploying. No system can guarantee exclusion when an authorized caller fabricates input or writes directly to the database.

## Dry-run and execution

Dry-run is the default and never sends an HTTP request.

```sh
node bulk-import.js --zip /private/selected.zip --audit /private/audit.xlsx --review /private/review.zip
```

After staging validation and approval, set the same strong, unique `IMPORT_TOKEN` on the server and in the invoking shell. The public gallery does not use a viewing key. The server needs DB_HOST, DB_USER and DB_PASSWORD. Anyone with the site URL can view and download eligible photos. Optional DB_PORT defaults to 4000 and DB_NAME defaults to `test`. Use a protected mechanism for tokens and do not place them in source control or shell history. For example, in a POSIX terminal supporting silent reads:

```sh
read -rs IMPORT_TOKEN
export IMPORT_TOKEN
node bulk-import.js --zip /private/selected.zip --audit /private/audit.xlsx --review /private/review.zip --url https://YOUR-HOST/import --execute
unset IMPORT_TOKEN
```

The client requires an import token of at least 32 characters, HTTPS except for loopback HTTP, and an endpoint path of `/import`. It stops after the first failed record, returns nonzero and reports counts plus the failed record ID. Network errors, 429 and 5xx are attempted at most three times. Other 4xx, including 409 conflicts, are not retried. A timeout may occur after the insert committed. There is no transaction across the whole batch. Inspect the outcome before rerunning.

## Size limits

The upstream TiDB documentation states a default 6 MiB limit for the entire row, not only the image. This candidate accepts at most 5 MiB of image bytes and 64 KiB of JSON metadata, leaving conservative space for row encoding and indexes. The image remains byte-for-byte unchanged. An over-limit image is rejected at dry-run and again by the server. The cluster's actual row limit, index size, packet size, quota and service-specific limits are unknown and must be measured in staging. This cap does not guarantee acceptance on a cluster configured below the documented default.

## Idempotency, conflicts and storage

`db.js` creates a new `rwhs_gallery_v2` table if absent. It has the prior photo and audit fields, plus a `payload_hash` and `provenance_json`. `id` is the primary key and `record_id` is unique. Existing v1 rows are not migrated or shown. Review and explicitly import approved records again after taking a backup. The candidate does not alter or delete existing v1 data.

An insert is followed by no full metadata reload. A new row is added to the running process's in-memory list. On a duplicate key, the endpoint compares a deterministic fingerprint of metadata, audit, provenance and photo checksum. An identical retry returns success. Any differing value returns HTTP 409 and preserves the existing row. The selected ZIP, audit and review ZIP hashes form part of the fingerprint. Repackaging an otherwise identical archive changes its hash and therefore produces a conflict. There is no automatic overwrite option. Multiple server replicas do not automatically synchronize their in-memory lists after an import. Use one replica for initial import or implement and validate explicit refresh before scaling.

At startup, database rows with missing, malformed, non-eligible or inconsistent provenance are excluded from the gallery. The fingerprint is checked. Photo bytes are verified against the stored checksum when read. The row's `issues` value is derived only after those checks. The server does not independently rerun image-similarity or the external review process.

## Remaining release checks

1. Review code, dependencies, existing data and access permissions. Back up the target database and ensure the service is authorized to create the v2 table.
2. With a staging TiDB account and synthetic images, verify TLS, schema creation, row/packet limits, quota, conflicts including concurrent retries, restart behavior and handling of interrupted batches. Confirm that invalid and legacy rows are not visible.
3. Check real review/audit/selected input files for completeness, provenance, accurate editing and expected excluded records. Only then run a dry-run. Large ZIPs and decoded images require local memory.
4. Test the gallery and both ZIP scopes with reviewed staging data. Verify exact image bytes, notices, hashes, sequence and record counts. Confirm multi-instance behavior and that disabling the import endpoint works.
5. Rotate credentials that appeared in a prior session, configure distinct secrets using a secure channel, and only deploy after the owner approves release. No live TiDB access, account changes, real photo transmission or deployment occurred while preparing this candidate.
