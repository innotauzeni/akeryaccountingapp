package com.telaccount.accounting.trade.application;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;

import java.util.Arrays;

/** The trade documents differ only in these facts. */
public enum Kind {
    INVOICE("invoices", "SALES_INVOICE", "AR.INVOICE", true, true),
    CREDIT_NOTE("credit-notes", "SALES_CREDIT", "AR.CREDIT", true, false),
    BILL("bills", "PURCHASE_BILL", "AP.BILL", false, false),
    DEBIT_NOTE("debit-notes", "PURCHASE_DEBIT", "AP.DEBIT", false, true),
    /** Charges a customer more than an invoice did. */
    SALES_DEBIT("customer-debit-notes", "SALES_DEBIT", "AR.DEBIT", true, true);

    public final String slug;
    public final String documentType;
    public final String permission;
    public final boolean sales;
    /** Whether posting debits the customer or supplier control account. */
    public final boolean controlDebit;

    Kind(String slug, String documentType, String permission, boolean sales, boolean controlDebit) {
        this.slug = slug;
        this.documentType = documentType;
        this.permission = permission;
        this.sales = sales;
        this.controlDebit = controlDebit;
    }

    public String partyKind() {
        return sales ? "CUSTOMER" : "SUPPLIER";
    }

    /** Invoices and bills are owed; credit and debit notes reduce what is owed. */
    public boolean reducesBalance() {
        return this == CREDIT_NOTE || this == DEBIT_NOTE;
    }

    public void require(String action) {
        if (!RequestContext.get().permissions().contains(permission + "." + action)) {
            throw ApiException.forbidden("You do not have permission for this action");
        }
    }

    public static Kind slug(String slug) {
        return Arrays.stream(values()).filter(k -> k.slug.equals(slug)).findFirst().orElseThrow(ApiException::notFound);
    }

    public static Kind type(String documentType) {
        return Arrays.stream(values()).filter(k -> k.documentType.equals(documentType)).findFirst().orElse(null);
    }
}
