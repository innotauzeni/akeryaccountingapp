package com.telaccount.accounting.lending;

import java.util.List;

/** The usual microfinance appraisal sheet: each criterion is rated 1 to 5 against three descriptions. A lender may change any of it. */
final class LoanCriteriaDefaults {
    private LoanCriteriaDefaults() {
    }

    // section, code, heading, question, strong (4 or 5), meets (3), weak (1 or 2), weight in its C, rule worked out from the figures (or null)
    static final List<String[]> ALL = List.of(
            new String[] {"CAPACITY", "2.1", "Capacity and cash flow", "To what extent does the business surplus cover the proposed monthly instalment?",
                    "The instalment is 20% or less of the monthly surplus.", "The instalment is between 20% and 25% of the monthly surplus.", "The instalment is between 25% and 30% of the monthly surplus, or more.", "90", "COVERAGE"},
            new String[] {"CAPACITY", "2.2", null, "To what extent does the client have debts with the business landlord and suppliers?",
                    "No rental arrears and no debts with suppliers.", "No rental arrears, and at most one supplier debt that is serviced without difficulty.", "Rental arrears, or several debts with several suppliers and difficulty servicing them.", "10", null},

            new String[] {"CHARACTER", "1.1", "Credit history", "Payment record on previous loans, from the credit bureau report",
                    "At least one loan and no arrears in the last 24 months.", "Has not borrowed before, or at least one month in arrears in the last 24 months.", "At least one loan with 2 months in arrears in the last 24 months.", "25", null},
            new String[] {"CHARACTER", "1.2", "Reputation", "Reputation in the community",
                    "Well known and established in the area; neighbours speak well of the client and the business.", "Somewhat known; neighbours can confirm the business exists.", "Neighbours are reluctant to talk about the client, or the client is new and the business cannot be confirmed.", "7", null},
            new String[] {"CHARACTER", "1.3", null, "Reputation with customers",
                    "Evidence of repeat and satisfied customers during the business visit.", "Some customers seen, or the officer could not speak to any customer.", "Evidence of customer complaints, or no customers.", "7", null},
            new String[] {"CHARACTER", "1.4", null, "Reputation with employees (if any)",
                    "Employees confirm wages are paid on time.", "Wages paid on time for the most part, or there are no employees.", "Employees complain wages are late or part paid.", "7", null},
            new String[] {"CHARACTER", "1.5", null, "Relations with family members",
                    "Positive and sound relations seen at the home visit.", "No family present, or average relations.", "Poor relations seen at the home visit.", "7", null},
            new String[] {"CHARACTER", "1.6", null, "Reputation with suppliers and creditors (if any)",
                    "Suppliers and creditors have never had payment problems.", "Some problems in the past but they still supply; or no supplier can give a reference.", "Significant payment problems and suppliers are hesitant to supply further.", "7", null},
            new String[] {"CHARACTER", "1.7", null, "Relationship with the guarantor",
                    "No difficulty finding a guarantor; a strong, long relationship.", "Some difficulty finding a guarantor but a past positive relationship; or a group loan.", "Difficulty finding a guarantor and no strong or long relationship.", "8", null},
            new String[] {"CHARACTER", "1.8", "Openness", "Follow-through on appointments and commitments during the application",
                    "Complete documents, on time or called if late, kept all commitments.", "Partly complete documents and sometimes late.", "Difficulty providing documents, often late, did not follow through.", "14", null},
            new String[] {"CHARACTER", "1.9", null, "Sharing of information during the home and business visits",
                    "Open and forthcoming with personal and business information.", "Gave what was asked without offering more.", "Reluctant, incomplete or inconsistent information; signs of non-disclosure.", "13", null},
            new String[] {"CHARACTER", "1.10", "Commitment", "Drive to excel in the business",
                    "Energy, enthusiasm, references and record show a person committed and driven to succeed.", "A person willing to make the effort needed.", "A person lacking the drive to make the business succeed.", "5", null},

            new String[] {"CONDITIONS", "3.1", "Is the loan appropriate?", "Loan purpose",
                    "A specific investment purpose and a reasonable loan size for it.", "General business use (working capital, restocking) and a reasonable size.", "Probably has other debts or obligations and may not use the loan for the business; or the size is illogical for the purpose.", "5", null},
            new String[] {"CONDITIONS", "3.2", null, "To what extent does the profitability of the business exceed the cost of the loan?",
                    "Return on the loan is higher than 1.8.", "Return on the loan is between 1.3 and 1.8.", "Return on the loan is below 1.3.", "35", "RETURN"},
            new String[] {"CONDITIONS", "3.3", "Competitiveness", "How long has the client operated the business?",
                    "More than 4 years.", "Between 1 and 4 years.", "Less than 1 year.", "5", null},
            new String[] {"CONDITIONS", "3.4", null, "Proven demand, shown by sales records over the last six months",
                    "Sales have risen consistently over the last six months.", "Sales have gone up and down with the economy.", "Sales flat or falling, or no adequate records.", "5", null},
            new String[] {"CONDITIONS", "3.5", null, "Competition where the client trades",
                    "Sole operator in the area, with high demand.", "Several competitors, with evidence of demand.", "One of many doing the same; too much supply for the demand.", "8", null},
            new String[] {"CONDITIONS", "3.6", null, "How easily can the business be copied?",
                    "Needs particular skills or a lot of capital; not easily copied.", "It can be copied.", "Easily copied; needs little capital.", "5", null},
            new String[] {"CONDITIONS", "3.7", "Soundness of the operation", "Does the client record all business transactions (debtors, creditors, sales)?",
                    "Tracks everything, keeps it up to date and can produce records promptly.", "Tracks sales and purchases properly; other things may not be tracked.", "Tracking is inconsistent, incomplete or out of date.", "5", null},
            new String[] {"CONDITIONS", "3.8", null, "Does the business operate legally, with the licences and permits it needs?",
                    "All required licences and permits, up to date.", "None required, or a lapsed licence or permit.", "No licence or permit though one is required.", "5", null},
            new String[] {"CONDITIONS", "3.9", null, "Does the business have the right and ability to occupy its premises?",
                    "A valid long lease, or the client owns the premises.", "In a high density area with an oral arrangement with the owner.", "Not in a high density area and no valid lease, or no permanent address.", "4", null},
            new String[] {"CONDITIONS", "3.10", null, "Is there a gap between the activity seen at the premises and what the client says?",
                    "No discrepancies.", "Some discrepancies.", "Many discrepancies (for example low stock and cash but high claimed sales).", "5", null},
            new String[] {"CONDITIONS", "3.11", null, "If the business depends on electricity, does the client have a generator or solar?",
                    "Has a generator or solar.", "No generator, but few outages in the area; or not dependent on electricity.", "Depends on electricity and has no generator.", "4", null},
            new String[] {"CONDITIONS", "3.12", null, "Any illness likely to hinder the client from running the business?",
                    "No known chronic ailment; full time in the business.", "Some days absent through sickness but no chronic ailment; or others can run the business.", "A known chronic ailment that has kept the client from the business.", "4", null},
            new String[] {"CONDITIONS", "3.13", "Volatility", "How much does the business rely on goods from outside the country?",
                    "Not reliant on imported goods.", "Relies somewhat on imports; local substitutes exist.", "Relies solely on imported goods.", "5", null},
            new String[] {"CONDITIONS", "3.14", null, "How seasonal are the sales?",
                    "No seasonal swings.", "Somewhat seasonal.", "Very seasonal.", "5", null},

            new String[] {"CAPITAL", "4.1", "Capital", "Is the client's own investment a reasonable ratio to the loan asked for?",
                    "The loan is less than 20% of the client's capital.", "The loan is between 20% and 40% of the client's capital.", "The loan is over 40% of the client's capital.", "80", "LOAN_TO_CAPITAL"},
            new String[] {"CAPITAL", "4.2", "Cash", "Does the client have savings or surplus to buffer against low business periods?",
                    "The monthly surplus covers at least 4 months of household spending.", "The monthly surplus covers between 2 and 4 months.", "The monthly surplus does not cover even 2 months.", "20", "SURPLUS_COVER"},

            new String[] {"COLLATERAL", "5.1", "Collateral", "Does the client have enough assets to cover the proposed loan?",
                    "A good number of valuable assets; worth far exceeds the loan.", "Enough assets, and those offered are appropriate to the loan.", "Few physical assets; those offered may be overstated.", "20", null},
            new String[] {"COLLATERAL", "5.2", null, "Is the spouse or partner willing to pledge the assets?",
                    "Spouse or partner expressed willingness.", "Neutral, or not present.", "Reluctance from the spouse or partner.", "20", null},
            new String[] {"COLLATERAL", "5.3", "Security coverage", "Is the principal security enough to cover the proposed instalments?",
                    "Instalment is 33% or less of the guarantor's monthly income; or the security recovers 125% or more of the loan.", "Instalment is 33% to 70% of the guarantor's income; or the security recovers 100% of the loan.", "Instalment is 70% to 100% of the guarantor's income; or the security recovers less than the loan.", "60", "SECURITY"});
}
