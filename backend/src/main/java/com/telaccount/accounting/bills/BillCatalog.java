package com.telaccount.accounting.bills;

import java.util.List;

/**
 * The services a company starts with, written as DaraERP's vending screen offers them. They are copied into the company's own list
 * the first time it is opened and are then the company's to change: fees, commission, names, what is switched on.
 */
final class BillCatalog {
    /** A service as the gateway needs it. */
    record Def(String code, String name, String merchant, String product, String accountLabel, boolean validate, boolean airtime, boolean needsProduct, String colour) {
    }

    static final List<Def> DEFAULTS = List.of(
            new Def("ZESA", "ZESA electricity", "ZETDC", "ZETDC_PREPAID", "Meter number", true, false, false, "#f59e0b"),
            new Def("ECONET", "Econet airtime", "ECONET", "ECONET_AIRTIME", "Phone number", false, true, false, "#0ea5e9"),
            new Def("NETONE", "NetOne airtime", "NETONE", "NETONE_AIRTIME", "Phone number", false, true, false, "#10b981"),
            new Def("TELECEL", "Telecel airtime", "TELECEL", "TELECEL_AIRTIME", "Phone number", false, true, false, "#ef4444"),
            new Def("DSTV", "DStv", "DSTV", "DSTV", "Smartcard number", true, false, false, "#6366f1"),
            new Def("NYARADZO", "Nyaradzo policy", "NYARADZO", "NYARADZO", "Policy number", true, false, false, "#334155"),
            new Def("MOONLIGHT", "Moonlight policy", "MOONLIGHT", "MOONLIGHT", "Policy number", true, false, false, "#1e293b"),
            new Def("TELONE", "TelOne", "TELONE", "TELONE", "Account number", true, false, true, "#8b5cf6"),
            new Def("ZOL", "ZOL internet", "ZOL", "ZOL", "ZOL account", true, false, true, "#0284c7"),
            new Def("HARARE", "Harare water", "HARARE", "HARARE", "Meter number", true, false, false, "#0ea5e9"),
            new Def("BULAWAYO", "Bulawayo city bill", "BYOBILL", "BYOBILL", "Account number", true, false, false, "#64748b"),
            new Def("GWERU", "Gweru city bill", "GWERU", "GWERU", "Account number", true, false, false, "#475569"),
            new Def("EDGARS", "Edgars account", "EDGARS", "EDGARS", "Edgars account", true, false, false, "#db2777"),
            new Def("JET", "Jet account", "JET", "JET", "Jet account", true, false, false, "#e11d48"),
            new Def("CUT", "CUT tuition", "CUT", "CUT_100", "Student number", true, false, false, "#7c3aed"));

    private BillCatalog() {
    }
}
