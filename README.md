# CS Order

**Bulk order entry, payment-proof photos and order browsing for Google Sheets.**

> Lightweight single-file web app + Google Apps Script backend for bulk order entry, payment-proof photo upload (Google Drive) and order browsing in Google Sheets.

Version: `2026.11.04-e`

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
- Phone numbers are matched regardless of prefix: `0812…`, `62812…` and `+62812…` find the same order.
- Date range filter and page sizes of 25 / 50 / 100 / 200 rows. Newest rows first.
- **Fast updates:** reopening the page shows the local copy immediately, then fetches only new orders in the background (**Sync**). **Reload all** re-downloads everything.
- A **Detail** button loads the full row (all 27 columns) from the sheet; a **View** button opens the payment-proof photo in a viewer window.

### Interface

- Sidebar navigation: **Integration**, **Input Order**, **Data Order**.
- Light and dark mode (follows the system setting and remembers your choice).
- Responsive layout; the sidebar becomes a slide-in menu on small screens.
- Connection status indicator in the sidebar.
- Fully self-contained: the icon is inline SVG, no image files are needed.

---

## How it works

```text
Browser (index.html)
    |   GET  ?action=ping | dump | row | photo  (read)
    |   POST {action:'upload'} | {rows:[...]}    (write)
    v
Google Apps Script Web App (kode.gs)
    |-- Google Sheets : order rows (one row per order)
    '-- Google Drive  : proof photos in "BUKTI ORDER JOSSVIT/YYYY-MM/"
```

The Web App URL is entered once on the **Integration** page and stored in the browser's `localStorage`. It is never written into the project files.

---

## Setup

**Requirements:** a Google account, a Google Spreadsheet and any modern browser.

### Step 1 — Prepare the backend

1. Open the target spreadsheet, then **Extensions > Apps Script**.
2. Replace the default code with the contents of `kode.gs`.
3. Edit the configuration constants at the top of the file:

| Constant          | Description                                                                                                                                                 |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SPREADSHEET_ID`  | ID of the spreadsheet (the part of its URL between `/d/` and `/edit`). Leave empty if the script was created from inside the spreadsheet (container-bound). |
| `SHEET_NAME`      | Name of the sheet that stores orders. Created automatically if it does not exist.                                                                           |
| `TIMEZONE`        | Default: `Asia/Jakarta`.                                                                                                                                    |
| `PHOTO_ROOT_NAME` | Name of the Drive folder for photos (created automatically).                                                                                                |

### Step 2 — Authorize Google Drive access (once)

1. In the Apps Script editor, choose the function **`authorize`** in the function dropdown and click **Run**.
2. Review permissions and click **Allow**. If Google shows "app not verified", choose **Advanced > Go to project (unsafe)**; this is your own script.

### Step 3 — Deploy as a Web App

1. **Deploy > New deployment**, type **Web app**.
2. **Execute as:** Me. **Who has access:** Anyone.
3. Click **Deploy** and copy the Web App URL (ends with `/exec`).

After every later change to `kode.gs`, use **Deploy > Manage deployments > Edit > New version > Deploy**. The URL stays the same.

### Step 4 — Connect the front end

1. Open `index.html` in a browser.
2. Go to **Integration**, paste the Web App URL and click **Save & test connection**. The sidebar indicator turns green when connected.

### Step 5 — Start using it

Open **Input Order**, fill in the form (or switch to **Paste Text**), review the batch, attach photos if needed and send.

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

Defined in `kode.gs`:

| Method | Request                                                                | Description                                                                                       |
| ------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `GET`  | `?action=ping`                                                         | Connection test                                                                                   |
| `GET`  | `?action=list&page=1&pageSize=50&q=text&from=yyyy-mm-dd&to=yyyy-mm-dd` | Server-side paginated search, newest first (kept for compatibility; the web page now uses `dump`) |
| `GET`  | `?action=dump&cols=NAMA\|NO.HP&start=2&limit=2000`                     | Returns only the requested columns for a row range (used to build the local search index)         |
| `GET`  | `?action=row&row=N`                                                    | Returns one full row (used by the Detail view)                                                    |
| `GET`  | `?action=photo&id=FILE_ID`                                             | Returns a proof photo (base64); only files inside the photo folder are served                     |
| `POST` | `{"action":"upload", ...}`                                             | Uploads one photo to Drive                                                                        |
| `POST` | `{"rows":[ {...}, ... ]}`                                              | Appends orders to the sheet                                                                       |

POST requests use `Content-Type: text/plain` to avoid CORS preflight requests.

---

## Security notes

> **Please read before using or publishing this project.**

- The Web App is deployed with access **Anyone** and has **no authentication**. Anyone who knows the `/exec` URL can read order data, read proof photos and add rows. Treat the URL like a password: do not publish or share it widely.
- Never commit your Web App URL or real spreadsheet ID to a public repository. Leave `SPREADSHEET_ID` empty (or use a placeholder) in the published copy of `kode.gs`.
- Photos are stored privately in your Drive. They are shown in the page only through the script; do not move them out of the `BUKTI ORDER JOSSVIT` folder tree.
- Orders contain personal data (names, phone numbers, addresses). Handle and store them according to the applicable privacy rules.
- For instant search, the Data Order page keeps a copy of the selected columns in the browser (IndexedDB) on each device. Do not use it on shared or public computers, and clear the browser data when a device is retired. Selecting fewer columns keeps less personal data on the device.
- For stronger protection, add a shared secret token that the page sends and `kode.gs` verifies, or restrict the Web App to your organization.

---

## Limitations

- The **Data Order** page is read-only (no edit or delete of saved rows).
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
