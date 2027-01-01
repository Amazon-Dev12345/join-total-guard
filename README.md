# Join Total Guard

See which rows make a left join change a total. Select a row to trace the amount back to the matching lines in your two CSV files.

**[Windows x64 ZIP](https://github.com/Amazon-Dev12345/join-total-guard/releases/latest/download/join-total-guard-windows-x64.zip)**

Extract the whole ZIP and start `join-total-guard.exe`. The unsigned Windows app uses the Microsoft Edge WebView2 Runtime. You can also open the HTML file directly in a modern browser, including on macOS and Linux.

**[Download the standalone app](https://github.com/Amazon-Dev12345/join-total-guard/releases/latest/download/join-total-guard.html)** and open it in a modern browser. The app reads your files in memory, makes no network requests and leaves both files unchanged.

![Join Total Guard showing the two updates that add 120 units](docs/preview.png)

From a source checkout, open [index.html](index.html) and keep the HTML, CSS and JavaScript files together. No installation, account or server is needed.

When a row has no exact match, inspect the evidence panel for blank keys or up to three possible matches that differ in case or surrounding spaces. These hints never change the totals.

## Why did 300 units become 420?

The built-in example matches [shipments](examples/shipments.csv) with [updates](examples/updates.csv) on `store`, `week` and `product`. The amount is `units`.

| Shipment | Matching updates | Before | After | Change |
| --- | --- | ---: | ---: | ---: |
| S101 | U1, U2 | 120 | 240 | +120 |
| S102 | U3 | 100 | 100 | 0 |
| S103 | None | 80 | 80 | 0 |
| **Total** | **3 rows become 4** | **300** | **420** | **+120** |

Both updates for S101 can be valid. Each gets a copy of the same 120 units. S103 has no update, so the left join keeps it once. The result is a 40% increase. Select **S101** to see both updates, or compare the [expected results](examples/expected.csv).

## Check your files

1. Choose **Open CSVs**. Put the file with the amount on the left and the file with potential matches on the right.
2. Choose a matching column from each file. The names can differ. Use **Add key pair** for each additional condition. All conditions must hold for a match.
3. Choose the amount and decide how to treat empty keys. **Never match empty fields** prevents a match if any key field is empty. **Match empty with empty** compares empty values like any other value.
4. Choose **Check totals**. Review **Multiple** even when the change is zero. Positive and negative amounts can cancel out. **Unmatched** shows rows kept once because there was no match.
5. Select a row to see its key values and matching source lines. **Edit join** lets you try different conditions. **Reset example** restores the original demonstration.

**Export exceptions** saves a CSV with one record per multiple or unmatched left row. Line numbers start at 1 and include the header. For a record spanning several lines, the first line identifies it. `right_lines` uses a pipe between numbers. `key_values` holds a JSON array in the order of the key pairs. The label uses the first ID-like column or falls back to the first column. Use the line number to distinguish identical labels. The exporter prefixes potentially executable labels with an apostrophe. Import identifiers as text in spreadsheets to preserve leading zeros.

## Calculation and limits

- Each left amount contributes `amount × max(1, matching right rows)`. The app indexes right rows by key and counts matches without constructing the merged table. It estimates the sum of one left column before any later filtering or grouping.
- Keys use exact text, including case, whitespace and leading zeros. There is no automatic conversion of dates, numbers or missing-value markers. A space is different from an empty field.
- Use UTF-8 comma-separated files with distinct, nonempty headers and a consistent column count. Quote fields containing commas, line breaks or double quotes. Escape a double quote by doubling it. Empty physical lines are skipped.
- Amounts accept plain signed decimals with a dot and up to 100 digits. Surrounding whitespace is ignored. Missing amounts, currency symbols, grouping separators and scientific notation block the report. Scaled integers keep the totals exact. Percentage change is rounded to a tenth and shown only for positive starting totals.
- This is an in-memory tool for small files. Each input is limited to 10 MiB, 100,000 data records, 256 columns and one million cells including headers. Exports are limited to roughly ten million characters. Very wide joins may exceed spreadsheet cell limits for matching lines.

## Development

The page uses plain JavaScript with no dependencies. Open `index.html` directly to try a change. Run the tests from this directory with a recent Node.js release.

```sh
node --test
node build.mjs
```

The tests cover the example, removing U2, duplicating U3, cancelling changes, exact decimals, key matching, quoted records, invalid input and exception exports.

The optional build command produces a single `join-total-guard.html` for offline use. It refuses to overwrite an existing file.

[MIT license](LICENSE)

## Rebuild the downloads

Run `node --test` and `node build.mjs` with a current Node.js installation. The latter creates a standalone HTML file in a clean checkout. On Windows x64, run `.\windows\build.ps1` from PowerShell with the .NET Framework 4 compiler installed. The script downloads the pinned WebView2 SDK, checks its digest, and packages the desktop app in `dist/`.
