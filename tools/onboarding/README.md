# Onboarding tool

`bulk.mjs` sets a large lender up from spreadsheets: standard roles, branches with lending limits, staff logins, customer files of any size, and bulk approval of customers that have been checked. It uses the same API as the screens, so every rule and every audit entry still applies.

```
node tools/onboarding/bulk.mjs <command> [file] --api https://loans.example.co.zw --email <admin login> --password <password>
```

Run it with no arguments to see every command and the file layouts. Add `--dry-run` to check a file and change nothing. The full process, and why each step is taken, is in `docs/LARGE_LENDER_IMPLEMENTATION.md`.

The commands, in the order they are used: `roles`, `branches`, `users`, `clients`, `approve-clients`, `clearing`, `loans`. `loans` replays running loans and their repayments from two files in date order (see Annex B of the playbook for the layouts); it checks both files first, never forces a repayment the system refuses, and can be run again to continue without entering anything twice.
