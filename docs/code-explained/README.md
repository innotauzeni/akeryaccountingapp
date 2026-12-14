# Code explained, line by line

One file per source file, written to be read next to the code.

| Explained file | Source |
|---|---|
| [ProjectController.md](ProjectController.md) | `backend/.../project/ProjectController.java` |

**Read this one first.** Every controller follows its pattern.

To add another file here, ask Claude: "explain `<path>` line by line in a markdown document". Good next files, in the order that teaches the most:
1. `platform/context/RequestContext.java` and `platform/security/ContextFilter.java` (who is calling)
2. `identity/application/AccessGuard.java` (permissions)
3. `ledger/application/JournalService.java` (how entries are posted)
4. `trade/application/TradeService.java` (invoices)
