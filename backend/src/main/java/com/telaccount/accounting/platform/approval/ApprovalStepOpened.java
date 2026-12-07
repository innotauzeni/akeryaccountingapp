package com.telaccount.accounting.platform.approval;

import com.telaccount.accounting.platform.context.RequestContext;

import java.util.Set;

/** A step is waiting for its approvers. Notifications listen for this after the change is saved. */
public record ApprovalStepOpened(RequestContext context, Long companyId, Long branchId, String title, String stepName,
                                 String approverType, Set<Long> approverIds, boolean allowSelf) {
}
