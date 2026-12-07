package com.telaccount.accounting.platform.approval;

/** Published when the last level approves, or anyone rejects. The owning module updates its document. */
public record ApprovalDecided(String documentType, Long documentId, boolean approved) {
}
