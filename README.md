# CS Order

**Bulk order entry, payment-proof photos and order browsing for Google Sheets.**

> Lightweight single-file web app + Google Apps Script backend for bulk order entry, payment-proof photo upload (Google Drive) and order browsing in Google Sheets, with per-user login.

Version: `2026.11.28-a`

---

## Table of contents

1. [Overview](#overview)
2. [Features](#features)
3. [How it works](#how-it-works)
4. [Setup](#setup)
5. [Order text format](#order-text-format)
6. [Spreadsheet columns](#spreadsheet-columns)
7. [Backend endpoints](#backend-endpoints)
8. [Security notes](#security-notes)
9. [Limitations](#limitations)
10. [Troubleshooting](#troubleshooting)
11. [Tech stack](#tech-stack)
12. [License](#license)

---

## Overview

CS Order is a small internal tool for customer-service teams that receive orders as formatted text messages (for example from WhatsApp or chat) and need to record them in a Google Spreadsheet quickly and consistently.

Instead of copying each field by hand, the user fills in a web form (default) or pastes one or many orders as text. The page parses and normalizes the data, lets the user review and edit it, optionally attaches a payment-proof photo, and sends everything to a Google Sheet through a Google Apps Script Web App.

The project has only two files, no build step and no external dependencies:

| File         | Purpose                                                                                                                    |
| ------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `index.html` | The whole front end (HTML + CSS + vanilla JavaScript). Open it directly in a browser; no server is required.               |
| `kode.gs`    | The Google Apps Script backend. It writes rows to a sheet, stores photos in Google Drive and serves data back to the page. |

---

## Features

### Login and accounts

> **Login is OFF by default.** Everything works without it. To turn it on, set `AUTH_ENABLED = true` in `kode.gs` **and** `LOGIN_ENABLED = true` in `index.html`, then follow the login steps in [Setup](#setup). The rest of this section describes the login feature once enabled.

- **Per-user login** with username and password. All data and actions are protected on the server: every request must carry a valid session token, only `login` and `ping` are open.
- **Roles:** `owner` (main admin), `admin` and `user` (CS or CRM division). All features are the same for every role; only the owner may type a different CS name / division on an order (user management for the owner is planned for phase 2).
- **The order's CS/CRM name and division come from the logged-in account.** The fields are filled in and locked in the form, overwritten for pasted text, and enforced again on the server, so they cannot be mistyped or spoofed.
- **7-day session.** After that the user logs in again. Changing a password, or an admin resetting it, signs the account out of every other device.
- **Users change their own password** (**My Account** page). Accounts created by an admin start with a temporary password that must be changed at first login.
- **Brute-force protection:** an account is locked for 15 minutes after 5 wrong passwords.
- **Activity log** (sheet `LOG` in a private spreadsheet): logins (successful, failed, blocked), logouts, password changes, order input and photo uploads. Passwords are never logged.
- **Logout clears local data:** the on-device search cache and any unsent orders are removed from the device.

### Input Order

- Two input modes: **Form Input** (default) and **Paste Text**. Both add orders to the same batch preview, so they can be mixed.
- **Form Input:** typed fields grouped by customer, product and payment; total payment is calculated automatically (product price + shipping − shipping discount, can be switched off); suggestion lists for ad source, product, payment method, courier, platform, CS and division are built from previously entered values; CS name and division are remembered for the next order. `Ctrl+Enter` adds the order.
- **Paste Text:** paste one or many orders at once, one after another, with automatic parsing of the order template (see [Order text format](#order-text-format)).
- Phone numbers are normalized: `08...`, `62...` and `+62...` all become `62...`.
- Numeric fields are stored as real numbers, exactly as entered.
- Preview table with validation (a missing name or phone number is highlighted).
- Edit any order in the preview (**Edit** button or double-click on a row).
- Remove individual orders from the batch before sending.
- Order date picker (defaults to today).
- Batches are sent to the sheet in chunks of 100 rows.
- **Background sending:** after **Send**, the batch leaves the screen at once and is sent in the background (queued in order), so the next order can be entered immediately. A log shows every batch with its total time and the time spent on the server (open sheet / write). If a send fails nothing is lost: the unsent orders go back to the list.
- Proof photos are uploaded up to 3 at a time. The server is pinged ("warmed up") when the page opens, when you come back to the tab after a few minutes, and when the first order of a batch is added. The **↻** button next to the connection status does it on demand and shows the round-trip time.

### Payment-proof photos

- Attach one photo per order: paste a screenshot (`Ctrl+V`), pick a file, or drag and drop. On phones, the file picker can use the camera or gallery.
- The **+ Photo** option is highlighted when the payment method is `NON COD` or when the total payment is `0`. It is available (marked "optional") on all other rows as well.
- Photos are compressed in the browser (longest side 1600 px, JPEG quality 75%), typically 150–300 KB each, before upload.
- Photos are uploaded to Google Drive (private) and only the link is saved in the sheet, so the spreadsheet stays light.
- Photos are uploaded first. If one upload fails, no rows are written to the sheet, and already-uploaded photos are not uploaded again on retry.

### Data Order

- **Instant search:** the selected columns are downloaded once and kept on the device (IndexedDB). Searching, date filtering and paging then run locally in milliseconds (about 2 ms on 7,800 rows in tests), with no round trip to Google. Results update as you type.
- **Choose how much to load:** pick which columns are loaded (presets: Minimal, Ringkas/Compact, Lengkap/Full, or custom). The fewer columns, the faster the first load and the smaller the local copy. The Date column is always loaded.
- **Choose where to search:** Name + phone (default), all loaded columns, or any single loaded column. Multiple words must all match.
- **Show: CS orders only / all rows.** Rows that other teams add directly in the spreadsheet (for example the warehouse team: only a tracking number in the name column, no phone number and no CS name) can be hidden with one switch. A row counts as a CS order when it has a phone number **or** a CS/CRM name. The **Row** column always shows the real spreadsheet row number, so numbers stay identical in both modes and only the totals differ; the summary chip shows how many non-CS rows are hidden. The choice is remembered per device and defaults to "CS orders only". The two columns used to tell them apart are always loaded in the background, even when not shown.
- Phone numbers are matched regardless of prefix: `0812…`, `62812…` and `+62812…` find the same order.
- Date range filter and page sizes of 25 / 50 / 100 / 200 rows. Newest rows first.
- **Fast updates:** reopening the page shows the local copy immediately, then fetches only new orders in the background. **Sync** needs a single request; while the page is open new orders are also fetched silently every 90 seconds. **Reload all** re-downloads everything (all chunks are requested in parallel) and is only needed when old rows were edited or deleted directly in the spreadsheet. The chip under the table shows how long the last sync took.
- A **Detail** button loads the full row (all 27 columns) from the sheet; a **View** button opens the payment-proof photo in a viewer window.

### Interface

- Sidebar navigation: **Integration**, **Input Order**, **Data Order**, **My Account**; the sidebar shows the signed-in name and role.
- Light and dark mode (follows the system setting and remembers your choice).
- Responsive layout; the sidebar becomes a slide-in menu on small screens.
- Connection status indicator in the sidebar.
- Fully self-contained: the icon is inline SVG, no image files are needed.

---

## How it works

```text
Browser (index.html)
    |   POST {action, token, ...}   (every request; the token is never put in the URL)
    |       login | ping                                   (no token)
    |       me | changePassword | logout | status          (account)
    |       dump | row | photo                              (read data)
    |       upload | rows                                   (write data)
    v
Google Apps Script Web App (kode.gs)
    |-- verifies the signed session token, then checks the account is still active
    |-- Google Sheets (orders)        : one row per order
    |-- Google Sheets (private users) : sheets USERS and LOG
    '-- Google Drive                  : proof photos in "BUKTI ORDER JOSSVIT/YYYY-MM/"
```

The Web App URL is entered once on the **Integration** page and stored in the browser's `localStorage`. It is never written into the project files.

---

## Setup

**Requirements:** a Google account, a Google Spreadsheet for orders, a second **private** empty Google Spreadsheet for users and logs, and any modern browser.

### Step 1 — Prepare the backend

1. Open the target spreadsheet, then **Extensions > Apps Script**.
2. Replace the default code with the contents of `kode.gs`.
3. Edit the configuration constants at the top of the file:

| Constant                                         | Description                                                                                                                                                 |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SPREADSHEET_ID`                                 | ID of the spreadsheet (the part of its URL between `/d/` and `/edit`). Leave empty if the script was created from inside the spreadsheet (container-bound). |
| `SHEET_NAME`                                     | Name of the sheet that stores orders. Created automatically if it does not exist.                                                                           |
| `TIMEZONE`                                       | Default: `Asia/Jakarta`.                                                                                                                                    |
| `AUTH_ENABLED`                                   | `false` (default) = no login. `true` = login required (see Setup).                                                                                          |
| `AUTH_SPREADSHEET_ID`                            | ID of the **private** spreadsheet that stores users and the activity log (sheets `USERS` and `LOG` are created automatically). Share it with nobody.        |
| `SESSION_DAYS`                                   | Login session length, default `7`.                                                                                                                          |
| `MIN_PASSWORD_LEN`, `MAX_FAILED`, `LOCK_MINUTES` | Password length, wrong-password limit and lock time (defaults 8, 5, 15).                                                                                    |
| `HASH_ROUNDS`                                    | Password hashing rounds, default `300`.                                                                                                                     |
| `PHOTO_ROOT_NAME`                                | Name of the Drive folder for photos (created automatically).                                                                                                |

### Step 2 — Authorize Google Drive access (once)

1. In the Apps Script editor, choose the function **`authorize`** in the function dropdown and click **Run**.
2. Review permissions and click **Allow**. If Google shows "app not verified", choose **Advanced > Go to project (unsafe)**; this is your own script.

### Step 3 — Create the main admin account (only when login is enabled)

1. In the Apps Script editor open **Project Settings** (gear icon) > **Script properties** > **Add script property** and add:
   - `OWNER_USERNAME` — lowercase username, for example `owner`
   - `OWNER_NAME` — the name shown in the app and written in the order's CS/CRM column
   - `OWNER_PASSWORD` — a **temporary** password (at least 8 characters)
2. Choose the function **`setupOwner`** and click **Run**. The temporary password is deleted from the properties automatically, and you must change it at first login.
3. Do not delete the properties `PEPPER` and `TOKEN_SECRET` (created automatically). If they are lost, every password must be reset.

**Adding staff (until the user-management page exists):** add the script properties `NEW_USERNAME`, `NEW_NAME`, `NEW_ROLE` (`user` or `admin`), `NEW_DIVISI` (`CS` or `CRM`) and `NEW_PASSWORD` (temporary), then run **`createUser`**.
**Forgotten password:** add `RESET_USERNAME` and `RESET_PASSWORD` (temporary), then run **`resetPassword`**. The user is signed out everywhere and must choose a new password at the next login.

### Step 4 — Deploy as a Web App

1. **Deploy > New deployment**, type **Web app**.
2. **Execute as:** Me. **Who has access:** Anyone (every data request still needs a login token).
3. Click **Deploy** and copy the Web App URL (ends with `/exec`).

After every later change to `kode.gs`, use **Deploy > Manage deployments > Edit > New version > Deploy**. The URL stays the same.

### Step 5 — Connect the front end

1. Open `index.html` in a browser.
2. **Without login (default):** go to **Integration**, paste the Web App URL and click **Save & test connection**.
3. **With login enabled:** on the login screen open **Pengaturan server**, paste the Web App URL (asked once per device), sign in with your username and temporary password, and choose a new password when prompted.

### Step 6 — Start using it

Open **Input Order**, fill in the form (or switch to **Paste Text**), review the batch, attach photos if needed and send. Your name and division are added to every order automatically.

---

## Order text format

This section applies to the **Paste Text** mode. Each order starts with a `Sumber Iklan :` line. The header line (`FORMAT ORDER ...`) is optional. Template (placeholders only):

```text
FORMAT ORDER

Sumber Iklan : <ad source>
Penerima : <customer name>
No.HP : <phone number>
Provinsi : <province>
Kota : <city>
Kecamatan : <district>
Alamat : <full address>
Kode Pos : <postal code>
Nama Produk : <product name>

Pembelian Produk
JV 100 : <quantity>
JV 200 : <quantity>
NX30 : <quantity>
NX60 : <quantity>
XF30 : <quantity>
XF60 : <quantity>

Harga Produk : <product price>
Ongkir : <shipping cost>
Pot. Ongkir : <shipping discount>
Total Pembayaran : <total payment>

Metode Pembayaran : <COD / NON COD>
Ekspedisi : <courier>
Platform : <platform>
Nama CS/CRM : <CS name>
Divisi : <division>
Ket.Cust : <notes, or ->
```

> Replace the placeholders with real values only inside the app. Never commit real customer data (names, phone numbers, addresses, order contents) to this repository.

Paste several orders one after another to send them in one batch. The field labels are matched in Indonesian, as in the template above.

---

## Spreadsheet columns

Columns are written in this order (the `BUKTI` header is added automatically to existing sheets if it is missing):

```text
TANGGAL, SUMBER IKLAN, NAMA, NO.HP, PROVINSI, KOTA, KECAMATAN, ALAMAT,
NAMA PRODUK, KODE POS, JV100, JV200, NX30, NX60, XF30, XF60, HARGA PRODUK,
ONGKIR, POT. ONGKIR, TOTAL PEMBAYARAN, METODE PEMBAYARAN, EKSPEDISI,
PLATFORM, NAMA CS/CRM, DIVISI, KET CUST, BUKTI
```

Notes:

- `NO.HP` and `KODE POS` are stored as text so leading digits are preserved.
- Quantity and price columns are stored as numbers.
- `BUKTI` contains the Google Drive link of the payment-proof photo (if any).
- To adapt the tool to other columns, edit `HEADERS` in `kode.gs` and `HEADERS` / `KEYMAP` in `index.html`.

---

## Backend endpoints

Defined in `kode.gs`. All requests are `POST` with a JSON body `{ "action": "...", "token": "...", ... }` sent as `Content-Type: text/plain` (this avoids CORS preflight requests). `GET` only answers a connection ping.

| Action           | Token | Description                                                                                                       |
| ---------------- | ----- | ----------------------------------------------------------------------------------------------------------------- |
| `ping`           | no    | Server check                                                                                                      |
| `login`          | no    | `username`, `password`, `device` → session token (7 days) and profile                                             |
| `me`             | yes   | Current profile and session expiry                                                                                |
| `changePassword` | yes   | `oldPassword`, `newPassword` → new token; all other sessions are revoked                                          |
| `logout`         | yes   | Writes the logout to the log (the token is discarded on the device)                                               |
| `status`         | yes   | Order sheet name and last row (connection test after login)                                                       |
| `dump`           | yes   | `cols=NAMA\|NO.HP`, `start`, `limit` → only the requested columns for a row range (builds the local search index) |
| `row`            | yes   | `row=N` → one full row (Detail view)                                                                              |
| `photo`          | yes   | `id` → a proof photo (base64); only files inside the photo folder tree are served                                 |
| `upload`         | yes   | Uploads one photo to Drive                                                                                        |
| `rows`           | yes   | `rows:[...]` → appends orders (max 200 per request). CS name and division are taken from the account              |

While login is **off**, `GET ?action=dump|row|photo|status` and the old body `{ "rows": [...] }` (without `action`) are still accepted, so older copies of `index.html` keep working. With login on, `GET` only answers a ping and every other request needs a token.

Responses use `{ "ok": false, "code": "AUTH" }` for an invalid or expired session and `"code": "MUST_CHANGE"` while a temporary password is still in use.

---

## Security notes

> **Please read before using or publishing this project.**

- The Web App is deployed with access **Anyone**, but **every action except `login` and `ping` requires a signed session token**. Without a valid login nobody can read order data, read photos or add rows.
- Passwords are never stored in plain text: they are hashed (salted HMAC-SHA256 with a secret key kept in Script properties, not in the spreadsheet). Nobody, including the owner, can read a password. Resetting is the only option.
- A session token is signed by the server, expires after 7 days and is invalidated immediately when the account is disabled, its password is changed or it is reset.
- The user spreadsheet (`USERS`, `LOG`) must stay **private to the owner**: it holds password hashes and account details. Do not share it.
- Orders are written to text-formatted cells, so values starting with `=` are stored as text and never run as spreadsheet formulas.
- Never commit your Web App URL or real spreadsheet IDs to a public repository. Leave `SPREADSHEET_ID` and `AUTH_SPREADSHEET_ID` empty (or use placeholders) in the published copy of `kode.gs`, and never put passwords in code.
- Photos are stored privately in your Drive. They are shown in the page only through the script; do not move them out of the `BUKTI ORDER JOSSVIT` folder tree.
- Orders contain personal data (names, phone numbers, addresses). Handle and store them according to the applicable privacy rules.
- For instant search, the Data Order page keeps a copy of the selected columns in the browser (IndexedDB) on each device. Logging out (or an expired or revoked session) clears that copy and any unsent orders. Do not use the app on shared or public computers, and clear the browser data when a device is retired. Selecting fewer columns keeps less personal data on the device.

---

## Limitations

- The **Data Order** page is read-only (no edit or delete of saved rows).
- Phase 1 of the login: there is no user-management page yet (accounts are created and reset from the Apps Script editor), no self-service "forgot password" and no activity viewer inside the app; the `LOG` sheet can be read in the private spreadsheet.
- The client IP address is not available in Apps Script. Only the time and the browser/device string are logged, and the device string can be faked.
- A user who types a wrong password 5 times locks that account for 15 minutes, including the real owner of the account.
- Password hashing uses a salted, keyed HMAC-SHA256 loop, not bcrypt. It is adequate for an internal tool when passwords are long enough, but it is not bank-grade.
- Changes made directly in the `USERS` sheet can take up to 10 minutes to apply because users are cached briefly on the server.
- There is no duplicate detection; do not send the same order twice.
- The first load of the Data Order page downloads the selected columns once (a few seconds for several thousand rows; longer for very large sheets or when all columns are selected). Later visits only fetch new rows.
- Search runs on the local copy. New orders appear after **Sync**; changes or deletions made directly in the spreadsheet to existing rows appear after **Reload all**.
- Existing rows with dates stored as text in a format other than `dd/MM/yyyy` or `yyyy-MM-dd` will not match the date filter.
- Subject to Google Apps Script quotas (execution time, Drive storage, daily request limits).
- Every device keeps its own copy of `index.html`. Make sure all users run the same version (shown at the bottom of the sidebar).

---

## Troubleshooting

**"Failed to connect"**
Check that the deployment is a Web App with access "Anyone" and that the URL ends with `/exec`. After editing `kode.gs`, deploy a **new version**.

**Sending or syncing feels slow**
Look at the numbers the app shows. In the send log, "terkirim dalam X dtk — proses di server Y dtk (buka sheet A, tulis B dtk)": if Y is small but X is large, the time is lost in the network / Apps Script start-up (try the ↻ button first, and keep the page open so the server stays warm). If "buka sheet" is large, the spreadsheet itself is heavy to open (many sheets or heavy formulas): move the order sheet to a lighter spreadsheet or use the Google Sheets advanced service. If "tulis" is large, formulas or triggers that depend on the order sheet are recalculating on every write.

**"Sesi tidak valid atau sudah berakhir"** (login enabled)
The 7-day session expired, or the password was changed/reset or the account disabled. Sign in again.

**Login says "Terlalu banyak percobaan gagal"**
The account is locked for 15 minutes after 5 wrong passwords. Wait, or ask the owner to run `resetPassword`.

**Nobody can log in after a restore or copy of the project**
The Script properties `PEPPER` / `TOKEN_SECRET` must be kept. If they were deleted or the script was copied, run `resetPassword` for each account (create the owner again with `setupOwner` if the `USERS` sheet is empty).

**Function `authorize` is not in the Run dropdown**
Apps Script hides functions whose names end with an underscore. Use the function named exactly `authorize` (no underscore).

**Photos fail to upload or cannot be viewed**
Run `authorize` once and re-deploy a new version so Drive permission is granted. Make sure the photo folder was not moved or deleted.

**The "+ Photo" button or newer features are missing on some devices**
That device is probably running an older copy of `index.html`. Compare the version number at the bottom of the sidebar and copy the latest file.

**Search shows old or missing orders**
Click **Sync** to fetch new orders, or **Reload all** if rows were edited or deleted directly in the spreadsheet.

**Data page shows nothing or an old error**
Click **Reload**. If `kode.gs` was changed, make sure the new version was deployed.

---

## Tech stack

- **Front end:** plain HTML, CSS and JavaScript (no frameworks, no build step).
- **Backend:** Google Apps Script (V8 runtime).
- **Storage:** Google Sheets (orders) and Google Drive (photos).

---

## License

Released under the [MIT License](LICENSE).
