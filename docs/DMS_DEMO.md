# Demonstrating Akery Document Management

Written for you, the person showing the system to a client who needs an electronic document management system (EDMS). It is not for the customer.

## 1. What is in the kit

| What | Where |
|---|---|
| The video (about 4 minutes) | `Akery-Documents-Video.webm` in `Desktop\Akery Demo Kit\Videos`, captions burnt in |
| Subtitles and narration | in `Desktop\Akery Demo Kit\Subtitles and narration` |
| A demonstration organisation | `node tools/demo/dms-seed.mjs`: folders, two staff, approval routes, ten PDF documents |
| Record the video again (freshly seeded) | `node tools/demo/record-dms-video.mjs --manager ... --password ...` |

## 2. The live demonstration (about 15 minutes)

Sign in as the **officer** first, then as the **manager**.

1. **Folders and access.** The officer does not see Human Resources. *Say:* "Each department sees its own files."
2. **Search.** Type `rent`: the lease is found by words inside the PDF.
3. **Open and preview** the office lease. Show tags, expiry date, versions and history.
![A document with its preview](images/demo/dms-preview.png)

4. **Upload** one of the client's own sample files (ask them to bring one).
5. **New version** of it, then **Send for approval** on *Contract approval*, and **Mark reviewed**.
6. Sign in as the manager: **Waiting for you**, then **Sign** with name and password.
![Waiting for the manager](images/demo/dms-waiting.png)
![Signed](images/demo/dms-signed.png)

7. **Folders and approval routes:** add a folder for one of their departments while they watch.
![Folders and routes](images/demo/dms-setup.png)

8. **Audit trail:** every upload, view, download, change and signature.

## 3. What to ask while showing it

- Which departments, and who may see whose files?
- Which documents need approval or signature, and by whom?
- How many documents exist today, on paper and as files? Who will scan the paper?
- How long must each kind be kept?

## 4. Say plainly what it does not do

- **No OCR:** scanned pages are stored and previewed, but their words cannot be searched. Titles and tags still find them.
- **The signature is a recorded electronic approval** (name, password, time, address and a fingerprint of the file), not a certificate-based digital signature. If they need certificates, that is extra work.
- **No scanner software, email capture, Outlook add-in, or editing of Word files inside the browser.** Download, edit, upload a new version.
- **Deleting** hides a document and keeps its history; folders with a retention period refuse deletion until it has passed.
- Files up to the size limit set for storage; accepted types are PDF, pictures, Word, Excel, PowerPoint, CSV and text.
