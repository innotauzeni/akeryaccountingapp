package com.telaccount.accounting.platform.logging;

/** Something was done and written to the audit trail. Carries identifiers only, never the values changed. */
public record AuditRecorded(long tenantId, Long companyId, Long branchId, String action, String entity, String entityId) {
}
