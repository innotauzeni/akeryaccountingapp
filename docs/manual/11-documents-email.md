# Step 5: Email, documents and the fiscal device

When the client sends an invoice to a customer, it must look like their invoice and reach the customer. This step sets up how documents look, how email is sent, and how fiscal receipts are issued.

## General settings: names, colours and printing

Go to **Settings → General Settings**. First choose where the change applies: **Organisation**, **This company** or **This branch**. A branch value beats the company's, which beats the organisation's. **Reset** removes a value at the level you chose.

![General settings](images/s15-settings.png)

| Group | What you can change |
|---|---|
| Branding | System name, logo, browser tab icon. Without a logo of their own, the Akery logo shows on screen (never on the client's invoices) |
| Sign-in page | Headline, footer note, background picture |
| Colours | Ready-made themes, or button, accent, menu and table header colours |
| Appearance | Button style, corner radius, font, text size, table spacing |
| Layout | Menu width, rows per page, page opened after sign-in |
| Printing | Letterhead details, bank details, terms and footer on invoices, journals and reports |
| Security | Minutes of inactivity before sign-out |
| Accounting | Compulsory cost centres on income and expense lines |

Changes preview immediately. Nothing is kept until you press **Save changes**.

> TIP: Set the logo and colours in the first visit. It costs ten minutes and the client immediately feels the system is theirs.

## The document designer

Go to **Settings → Document Designer**. One designer covers invoices, proformas, quotations, orders, delivery and transfer notes, purchase documents, receipts, payslips, loan schedules and rent statements.

![The document designer](images/s14-document-designer.png)

1. Start from one of the ready designs: *Classic*, *Fiscal rose*, *Modern band*, *Minimal* or *Till receipt*.
2. Add and arrange items from **Add to the page**: text, logo, picture, boxes, company details, customer, dates, items table, totals, notes, bank details, signature, ZIMRA QR, fiscal details, footer.
3. In text boxes the placeholders `{company} {address} {phone} {email} {tin} {vat} {number} {total} {party}` are filled in when printing.
4. Choose **Used for** (one type, or all documents), tick **Default**, and **Save**.

A document prints with the default for its type, otherwise the default for all, otherwise *Classic*. A company's own default always wins over one for all companies.

### A fiscal tax invoice

An invoice is titled **Fiscal tax invoice** (a credit note **Fiscal credit note**) once ZIMRA has accepted it. Until then it prints as **Tax invoice** for a VAT-registered company, so an unfiscalised document never claims to be fiscal.

### Moving designs

**Export** saves a file that **Import a design** opens in any company. The **AI designer** can start from a description or a sample invoice (PDF, picture, HTML, XML or RDL) in another system; its result is a starting point to check and correct. What you attach is sent to the AI service, so use a sample without sensitive figures.

> WHY: Clients judge a system by what their customers receive. A branded invoice that matches their old one makes the move to the new system invisible to customers.

## Email

Go to **Settings → Email Configuration** and enter the client's SMTP server (host, port, user, password, from address). Press **Send test**. Gmail needs an *app password*.

![Email configuration](images/s13-email-settings.png)

The system sends: approval requests, invoices and statements, bulk email, and the sign-up and password codes (those use the platform's email provider, not the client's).

### Bulk email

**Customer → Bulk Email** sends to all customers, all suppliers, or typed addresses. `{name}` in the message becomes the person's name.

- Up to 5,000 recipients a message. A credit is taken for each email; anything not delivered to the provider is returned.
- "Sent" means the provider accepted it. Bounces and opens are not tracked.
- When someone asks to stop, enter the address under **Unsubscribe someone**.
- Send only to people who agreed to receive messages; providers close accounts that send spam.

![Bulk email](images/s86-bulk-email.png)

## The fiscal device (ZIMRA through FiscalHub)

A VAT-registered business in Zimbabwe must issue fiscal tax invoices. The system does this through a fiscal service called FiscalHub.

1. At the FiscalHub site create an API token for a **test** device first.
2. Go to **Fiscalisation → Fiscal Devices** and **Add**: the branch, the device id and the token. Press the test button.
3. Post an invoice, then press **Fiscalise**. The fiscal number, verification link and QR code come back and appear on the invoice.

![Fiscal devices](images/s98-fiscal-devices.png)

**Fiscalisation → Fiscal Receipts** lists every attempt and any reason a document was refused.

![Fiscal receipts](images/s99-fiscal-receipts.png)

- A fiscalised invoice cannot be cancelled: raise a **credit note**, which is fiscalised too.
- A customer debit note is fiscalised by choosing the original fiscalised invoice.
- The customer's name and TIN are sent only when the TIN has ten digits.
- A point-of-sale till can fiscalise each sale automatically (Chapter 22).

> NOTE: Do the first fiscalisation with the client's **test** device before switching to the live device, and keep the test and live devices clearly named.

## What you have after this step

- The client's logo, colours and letterhead.
- Documents designed and saved as defaults.
- Email that sends a test message.
- A fiscal device that fiscalises a test invoice.

---pagebreak---

## Why now

Documents are created by everything in the next steps. If the design and numbering are right now, no document the client makes will need to be printed again.
