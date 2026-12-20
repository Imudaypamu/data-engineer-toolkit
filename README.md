# Data Engineer Toolkit

> The small conversions a data engineer does twenty times a day, in one toolbar popup. Works offline.

© 2026 Imudaypamu · Source: [github.com/Imudaypamu/data-engineer-toolkit](https://github.com/Imudaypamu/data-engineer-toolkit)

**Data Engineer Toolkit** is a Microsoft Edge and Google Chrome extension. It covers ARN and S3 path conversion, cron and EventBridge schedules, epoch timestamps, JWT / Base64 / gzip decoding, JSON ↔ CSV, PySpark schema generation, SQL formatting, and Spark / Glue sizing. Click the toolbar icon (or press **Alt+Shift+D**). You can also select text on any page, right-click and choose **Open in Data Engineer Toolkit**: the right tool is picked automatically.

![Manifest V3](https://img.shields.io/badge/Manifest-V3-1757ac) ![Edge](https://img.shields.io/badge/Edge-supported-0078d7) ![Chrome](https://img.shields.io/badge/Chrome-supported-4285f4) ![Offline](https://img.shields.io/badge/works-offline-00b894)

## Tools

| Tool | Paste… | Get… |
|---|---|---|
| ☁ **ARN & S3** | Any ARN, `s3://` / `s3a://` URI, S3 HTTPS URL (virtual-hosted or path style), S3 console URL, SQS queue URL | ARN parts, a **console deep link** for 20+ services (Glue jobs, crawlers and tables, Lambda, Step Functions, IAM, S3, DynamoDB, SQS, SNS, Kinesis, Firehose, CloudWatch Logs, EMR, Athena, Redshift, MWAA…), every S3 form, AWS CLI / boto3 / PySpark snippets, the IAM resource string, SQS URL ↔ ARN |
| ⏱ **Cron** | `cron(0 6 ? * MON-FRI *)`, `rate(30 minutes)`, Unix `*/15 9-17 * * 1-5`, Quartz `0 0 2 ? * SUN#1` | A plain-English description, warnings (every minute, skipped short months, DST hours, Unix day-of-month OR day-of-week), conversion between Unix, Quartz, EventBridge and Airflow, and the next 10 runs in any time zone |
| 🕒 **Time** | `now`, epoch seconds / ms / µs / ns (auto-detected), ISO-8601, `2026-12-17 06:30:00` | Every epoch unit, ISO, SQL timestamp, RFC 2822, relative time, day of year, ISO week, quarter, the `year=/month=/day=/hour=` **S3 partition path**, and nine time zones |
| 🔓 **Decode** | JWT, Base64 or Base64URL (also with **gzip / zlib** inside, as in CloudWatch Logs subscriptions or Kinesis records), URL-encoded text, hex, escaped strings | Decoded text (JSON pretty-printed); JWT header, payload, claims and expiry. **Encode** mode gives Base64, URL, hex, JSON string and gzip+Base64. **Hash** mode gives SHA-1, SHA-256 and SHA-512 |
| { } **JSON / CSV** | JSON, JSON Lines, API responses, CSV / TSV / `;` / `\|` | Format, minify, → JSON Lines, → CSV (nested keys flattened), CSV → JSON (quoted fields and types handled). **Schema** gives a PySpark `StructType`, Spark DDL and an Athena / Glue `CREATE EXTERNAL TABLE`. Errors show line and column |
| ⌗ **SQL** | Spark SQL, Athena, Redshift, Hive | Formatted SQL: one clause per line, indented CTEs and subqueries, `AND` / `OR` on their own lines (but not inside `BETWEEN`), uppercase keywords optional, 2 or 4 spaces. Also minify |
| ⚙ **Sizing & cost** | Node cores, memory and count; or Glue worker type, workers, run time and runs per day | `spark-submit` settings (executors, cores, memory, overhead, partitions), and Glue cost per run, day and month (standard or Flex) |

The popup remembers what you last typed in each tool. **↗ Open in a tab** gives the full-width layout.

## Privacy

- Permissions: `contextMenus` (right-click entry) and `storage` (remembers your inputs on this device).
- Everything runs locally in the extension. There are no network requests, analytics or remote code, so tokens and data you paste never leave the browser.
- JWT signatures are **not** verified. The tool only decodes the token.

<!-- common:start -->
## Installation

Works in **Microsoft Edge** and **Google Chrome** (Manifest V3, version 114 or newer) and other Chromium browsers.

**From a release**

1. Download `data-engineer-toolkit-x.y.z.zip` from the [Releases](https://github.com/Imudaypamu/data-engineer-toolkit/releases) page and unzip it.
2. Open `edge://extensions` (Edge) or `chrome://extensions` (Chrome).
3. Turn on **Developer mode**, click **Load unpacked**, and pick the unzipped folder.
4. Pin the extension from the puzzle-piece menu so its icon stays in the toolbar.

**From source**

```bash
git clone https://github.com/Imudaypamu/data-engineer-toolkit.git
```
Then use **Load unpacked** on the cloned folder. After you edit a file, click the reload icon on the extension's card.

## Development

| Task | Command |
|---|---|
| Run unit tests | `node test/run.js` |
| Build the store / release zip | `python scripts/package.py` → `dist/data-engineer-toolkit-<version>.zip` |
| Debug | `edge://extensions` → the extension's card → **Inspect views** (service worker or page) |

Plain JavaScript with **no dependencies, no build step and no remote code**. Everything runs locally in your browser, and nothing is sent anywhere.

```
manifest.json   # Manifest V3
background.js   # service worker
lib/            # logic with no browser APIs (unit-tested in Node)
shared/         # UI kit: ui.css, charts.js (SVG charts), theme.js (light/dark)
icons/          # 16, 32, 48 and 128 px icons
test/           # zero-dependency unit tests
```

## Branching model

| Branch | Purpose |
|---|---|
| `main` | Stable, released code. Every release is tagged. |
| `develop` | Integration branch. Feature branches merge here first. |
| `release` | Release staging: version bump, changelog and final checks before merging into `main`. |

Workflow: `feature/*` → `develop` → `release` → `main` (tagged `vX.Y.Z`).

## License

[MIT](LICENSE) · © 2026 Imudaypamu · Source: [github.com/Imudaypamu/data-engineer-toolkit](https://github.com/Imudaypamu/data-engineer-toolkit)
<!-- common:end -->
