# Connecting other systems: webhooks, keys and the API

A business rarely lives in one program. A web shop must create invoices; a bank feed must bring statement lines; a dashboard must read balances. The system offers three ways to connect.

| Need | Use |
|---|---|
| Be told when something happens | **Webhooks** |
| Let a program read or write data | **System keys** and the API |
| Receive bank statement lines automatically | The bank statement feed (with a system key) |
| Fiscalise invoices | The fiscal device (Chapter 11) |

## Webhooks

**Settings → Webhooks.** A webhook tells another system when something happens: an invoice posted, a receipt recorded, a customer changed, and so on.

![Webhooks](images/s100-webhooks.png)

1. Give a name and an **https** address, choose the events, save, and **copy the signing secret** (shown once).
2. **Send test**, then look under *Recent messages*.

Your system receives JSON: `{id, event, occurredAt, companyId, branchId, recordId}`, with headers:

| Header | Meaning |
|---|---|
| `X-Akery-Event` | The event name |
| `X-Akery-Delivery` | The delivery id |
| `X-Akery-Signature` | `sha256=` and the HMAC-SHA256 of the body, using the secret |

**Check the signature**, answer with a 2xx status, then read the details through the API. Failures are retried after 1, 5, 30 and 120 minutes. A message can arrive more than once: use `id` to ignore repeats. **No amounts or personal details are sent**, only identifiers.

> WHY: Sending only identifiers means a webhook receiver that is compromised learns almost nothing, and the receiving program has to ask the system, with proper authority, for any detail. Signatures let it know the message really came from here.

## System keys

**Settings → System Keys.** A key lets a program use the API for one company.

![System keys](images/s101-api-keys.png)

1. Choose **Read only** or **Read and write**, and how long the key lasts.
2. **Copy it when shown.** It is shown once.
3. The program sends `Authorization: Bearer ak_…`, and `X-Branch-Id` when it creates things.

A key **never exceeds its creator's own permissions**, cannot reach users, roles, settings, logs or sign-in, and stops if that person is deactivated. Revoke it at once if it leaks.

> TIP: Make one key per program, with the lowest authority it needs, and name it after the program. If one leaks you revoke one key and nothing else changes.

## The API

The system has a web API that a program can call with a system key. A page that lists the endpoints is available on the server (the interface documentation at `/swagger-ui`, where enabled). Typical uses: reading customer and invoice lists, creating invoices from a web shop, sending bank statement lines.

### Sending bank statement lines

```
POST /api/bank-statements
Authorization: Bearer ak_…
{"accountId": 12, "lines": [{"date": "2026-03-05", "description": "ZIPIT J MOYO", "reference": "FT123", "amount": 150.00}]}
```

Money in is positive, in the bank account's currency. `accountId` is the account's ledger account. Lines are matched in the next reconciliation (Chapter 18).

## Notifications and email as outbound connections

The bell is not sent anywhere: it reflects the current position. Email is sent only for approvals, documents and bulk messages the user chooses.

## Fiscal device

Covered in Chapter 11: the fiscal service is an outbound connection the system makes on the client's behalf, using the device token the client has set.

## Security of connections

- Webhook addresses must be https.
- Tokens and secrets are stored encrypted with the server's key and never shown again.
- Every call by a key is recorded in the audit trail with the key's name.

---pagebreak---

## Summary

- Webhooks say that something happened (identifiers only); keys let a program ask.
- Make a key for each program with the least authority; revoke on suspicion.
