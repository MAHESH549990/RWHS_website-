# RWHS photo register

A private gallery for block and site downloads. Each ZIP contains a filtered Excel register and the supplied images in planned order. Dates describe the plan. No image pixels, metadata or timestamps are changed during export. Browser thumbnails are resized.

## Setup

Use Node 22.13 or newer. Run `npm ci` and `npm test`. Keep the private files outside Git in a persistent directory named data or set DATA_DIR to its absolute path.

- RWHS_Conversion_Audit_Report.xlsx with Audit_Report
- RWHS-Photo-Review-245.xlsx with All records
- Photos/ containing extracted JPEG, PNG or WebP files named by record ID, for example 3969.jpg or REC3969_field.png. Nested folders are supported. Use one file per ID. Unmatched filenames are listed in the private review.

Set GALLERY_TOKEN to a private random value of 32 characters or more. Run `npm start`. Open http://localhost:3010 and enter the token. For hosting use HTTPS, a private mounted data directory and the host's PORT variable. The access key grants access to all eligible blocks. Restart after changing the collection.

## Review before release

Run `node review.js Hurda Hurda_Review.zip` to create a private exception archive. Run `node review.js` for all blocks. Keep this ZIP separate from client downloads. The register lists planned sequence and reasons for each exclusion. The scanner checks all loaded blocks together, then filters the export.

The gallery excludes every member of a repeated link or decoded pixel group, possible visual matches, duplicate assignments, missing or invalid photos, workbook mismatches, conversion errors, failed pairs of links and schedule flags. A visual candidate has mean absolute RGB difference at most 3 on a 24 by 24 thumbnail. This heuristic can miss crops and major edits or flag distinct views. Review manually. Unreadable photos are listed only. Files over 32 MiB or 40 million pixels are withheld. Confirm field records independently.

The application reads local files only. It does not fetch spreadsheet URLs or expose the private review ZIP. Source URLs and prior status fields in the workbooks may be stale.
