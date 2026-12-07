package com.telaccount.accounting.banking;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Set;

@RestController
@RequestMapping("/api/reconciliations")
class ReconciliationController {
    record Complete(@NotNull Long accountId, @NotNull LocalDate statementDate, @NotNull BigDecimal statementBalance,
                    @NotNull Set<Long> lineIds) {
    }

    private final ReconciliationService service;

    ReconciliationController(ReconciliationService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('CSH.RECON.VIEW')")
    ReconciliationService.Worksheet worksheet(@RequestParam long accountId, @RequestParam LocalDate to) {
        return service.worksheet(accountId, to);
    }

    @PostMapping
    @PreAuthorize("hasAuthority('CSH.RECON.CREATE')")
    void complete(@Valid @RequestBody Complete body) {
        service.complete(body.accountId(), body.statementDate(), body.statementBalance(), body.lineIds());
    }

    @PostMapping("/{id}/reopen")
    @PreAuthorize("hasAuthority('CSH.RECON.REVERSE')")
    void reopen(@PathVariable long id) {
        service.reopen(id);
    }
}
