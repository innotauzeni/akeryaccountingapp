package com.telaccount.accounting.platform.billing;

import java.util.*;

/**
 * What a business says it wants to use. Each choice opens whole menu modules, or single screens of a module (a shop till needs
 * products and customers but not the rest of sales). The books are kept for every organisation whether or not it chose to see them.
 */
public final class BusinessChoices {
    /** @param modules menu modules opened whole; {@code screens} permission prefixes opened on their own */
    public record Choice(String code, String name, String about, List<String> modules, List<String> screens) {
    }

    /** Running the organisation itself: always there. */
    static final Set<String> ALWAYS = Set.of("ORG", "SEC", "LOG", "SET", "PLT");

    /** What a business that bills people needs from sales, without the whole sales menu. */
    private static final List<String> BILLING = List.of("AR.INVOICE.", "AR.RECEIPT.", "AR.CREDIT.", "AR.CUSTOMER.", "AR.AGEING.");

    public static final List<Choice> ALL = List.of(
            of("ACCOUNTING", "Accounting", "The books, banking and financial reports", List.of("FIN", "RPT"), List.of()),
            of("SALES", "Sales and invoicing", "Quotations, invoices, receipts, customers", List.of("AR", "CUS"), List.of()),
            of("PURCHASES", "Purchases", "Orders, supplier invoices and payments", List.of("AP"), List.of()),
            of("STOCK", "Products and stock", "Products, warehouses, stock takes", List.of("PRD"), List.of()),
            of("POS", "Point of sale", "Shop till, offers, loyalty, vouchers", List.of("PRD"), List.of("POS.", "AR.CUSTOMER.")),
            of("CRM", "CRM", "Leads, deals and follow-ups", List.of("CRM"), List.of("AR.CUSTOMER.")),
            of("LOANS", "Lending and loans", "Clients, applications, repayments, arrears", List.of("LON"), List.of()),
            of("SCHOOL", "School fees", "Students, term billing, arrears", List.of("SCH"), BILLING),
            of("RENTAL", "Rentals", "Properties, leases, rent and landlords", List.of("REN"), BILLING),
            of("FLEET", "Fleet", "Vehicles, fuel, repairs, licences", List.of("FLT"), List.of()),
            of("LOGISTICS", "Logistics", "Transport jobs, trips, freight invoices", List.of("TRN"), BILLING),
            of("CARHIRE", "Car rental", "Bookings, deposits, returns and invoices", List.of("CAR"), with(BILLING, "FLT.VEHICLE.", "FLT.SERVICE.", "FLT.DOCUMENT.", "FLT.FUEL.")),
            of("INSURANCE", "Insurance brokerage", "Policies, premiums, commission and claims", List.of("INS"), BILLING),
            of("BILLS", "Bill payments", "Sell ZESA tokens, airtime, DStv, Nyaradzo and other bills from a prepaid float, with fees and commission", List.of("BIL"), List.of()),
            of("FARMING", "Farming", "Crops by season, spraying records, harvests into stock, rainfall, livestock and cost per hectare", List.of("AGR", "PRD"), with(BILLING, "AP.SUPPLIER.", "AP.BILL.", "AP.PAYMENT.", "AP.AGEING.", "PAY.SETUP.")),
            of("CONSTRUCTION", "Construction", "Projects, timesheets, materials, subcontractors, claims and job costing", List.of("CON", "PRD"), with(BILLING, "AP.SUPPLIER.", "AP.BILL.", "AP.PAYMENT.", "AP.AGEING.", "PAY.SETUP.")),
            of("PAYROLL", "Payroll", "Employees, payslips, PAYE and NSSA", List.of("PAY"), List.of()),
            of("ASSETS", "Fixed assets", "Register, depreciation, disposals", List.of("FAS"), List.of()),
            of("BUREAU", "Bureau de change", "Currency dealing and cash-ups", List.of("BDC"), List.of()),
            of("MANUFACTURING", "Manufacturing", "Recipes and production orders", List.of("MFG", "PRD"), List.of()),
            of("PROJECTS", "Projects", "Projects, time and billing", List.of("PRJ"), BILLING),
            of("DOCUMENTS", "Document management", "Folders, approvals, signing, search", List.of("DMS"), List.of()),
            of("APPROVALS", "Approvals", "Who must approve what", List.of("APR"), List.of()),
            of("FISCAL", "ZIMRA fiscalisation", "Fiscal devices and receipts", List.of("FIS"), List.of()));

    private static List<String> with(List<String> base, String... more) {
        List<String> out = new ArrayList<>(base);
        out.addAll(List.of(more));
        return out;
    }

    private BusinessChoices() {
    }

    private static Choice of(String code, String name, String about, List<String> modules, List<String> screens) {
        return new Choice(code, name, about, modules, screens);
    }

    public static boolean known(String code) {
        return ALL.stream().anyMatch(c -> c.code().equals(code));
    }

    /** The choice that sells a menu module, if any: used when a request for a module is approved. */
    static Optional<String> forModule(String module) {
        return ALL.stream().filter(c -> !c.modules().isEmpty() && c.modules().getFirst().equals(module)).map(Choice::code).findFirst();
    }

    static boolean allows(Set<String> chosen, String module, String permission) {
        if (module == null || ALWAYS.contains(module)) {
            return true;
        }
        for (Choice c : ALL) {
            if (chosen.contains(c.code()) && (c.modules().contains(module) || c.screens().stream().anyMatch(permission::startsWith))) {
                return true;
            }
        }
        return false;
    }
}
