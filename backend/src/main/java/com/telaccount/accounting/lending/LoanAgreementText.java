package com.telaccount.accounting.lending;

/**
 * The wording a lender starts with for its loan agreement. It is written in plain paragraphs: a line starting with "# " is the title, "## " a heading,
 * a blank line starts a new paragraph, and words in double curly brackets are filled in from the loan. The lender can change all of it under
 * Loan Agreement Wording. Have a lawyer check any wording before it is used.
 */
final class LoanAgreementText {
    static final String DEFAULT = """
            # AGREEMENT OF LOAN

            Agreement number {{agreement_number}}, made on {{date}}, by and between {{lender}} (the Lender) and {{borrower}} (the Borrower).

            ## The borrower and the loan

            Borrower: {{borrower}}. National ID: {{id_number}}. Address: {{address}}. Phone: {{phone}}.

            Loan product: {{product}}. Loan amount: {{currency}} {{amount}}. Number of instalments: {{instalments}} ({{repayment_frequency}}), of about {{currency}} {{instalment_amount}} each. First instalment due on {{first_due}}. Last instalment due on {{maturity}}.

            ## 1. Interpretation

            1.1 The headings are for reference only. 1.2 Words in the singular include the plural and the other way round. 1.3 "Capital Sum" means the loan amount above, or what is left of it from time to time. 1.4 "Notice" means a written notice. 1.5 When a number of days is given, the first day is left out and the last day is counted, and it must be a working day.

            ## 2. The loan

            2.1 The Lender lends the Capital Sum to the Borrower, who borrows it. 2.2 The money is paid out after the Borrower has signed this Agreement and the security in clause 8 has been received, to the payment channel in clause 4.

            ## 3. Charges

            3.1 Interest: {{interest_rate}}, worked out {{method}}. Interest is paid with each instalment.

            3.2 Administration fee: {{admin_fee}}, taken once from the money paid out.

            3.3 Credit life insurance: {{insurance}}, taken once from the money paid out. If the Borrower dies, the next of kin must bring a certified copy of the death certificate to the Lender.

            3.4 Penalty on late payment: {{penalty}}, counted from the date payment was due until it is paid, without harming any other right of the Lender.

            3.5 Payments made ahead of their due date: {{early_charge}}

            3.6 Follow-up and legal costs. If the Borrower does not pay on time, the Lender may charge the cost of visits, letters of demand and calls, and any legal costs on the scale between legal practitioner and client, together with collection charges.

            3.7 Costs of registering security are for the Borrower's account.

            ## 4. Payout

            4.1 The net amount, which is the loan less the fees and insurance above ({{currency}} {{net_payout}}), is paid through the channel the Borrower asked for: {{payout_channel}}. Details given by the Borrower: {{payout_details}}. 4.2 The Borrower confirms receipt of the money by signing or by thumbprint, or by the payment record of the channel used.

            ## 5. Purpose of the loan

            5.1 The loan is granted for: {{purpose}}. 5.2 The Borrower agrees to use it only for that purpose.

            ## 6. Repayments

            6.1 The Borrower repays the loan on the dates in the Schedule below. 6.2 Payments are made in the currency of the loan, into an account or through a channel the Lender names. 6.3 When a payment is received, the Lender applies it first to fees and charges, then to penalties, then to interest, and the rest to capital. 6.4 When the last instalment has fallen due, everything still owing is due and payable at once.

            ## 7. Payments ahead of time

            7.1 {{advance_policy}}

            ## 8. Security and guarantors

            8.1 The Borrower gives the following security, which the Lender may sell if the Borrower fails to pay. The Borrower will not sell, pledge or give away the security while any amount is owing, without the Lender's written consent.

            {{security}}

            8.2 The following people stand guarantor for the Borrower and are bound with the Borrower for the whole amount owing.

            {{guarantors}}

            ## 9. Monitoring

            9.1 The Lender may check on the Borrower's business and household while any amount is owing. 9.2 The Borrower will give the Lender financial information when asked. 9.3 The Borrower will not take other credit without telling the Lender in writing.

            ## 10. Undertakings by the Borrower

            10.1 The Borrower allows the Lender to take any amount due from the Borrower's accounts with the Lender. 10.2 The Borrower says that signing this Agreement breaks no law and no other contract. 10.3 The Borrower will not give any guarantee that would make it harder to repay this loan. 10.4 The Lender may visit the Borrower's home, business or workplace to collect money that is due.

            ## 11. Default

            11.1 The Borrower is in default if an amount is not paid on its due date and is still not paid 7 days after a written notice, or if the Borrower breaks another term and does not put it right within 7 days of a notice, is declared insolvent, has property attached, or gave false information. 11.2 On default the Lender may cancel this Agreement and claim everything owing at once, and may sell the security. 11.3 The Borrower pays all costs of enforcing this Agreement.

            ## 12. Rescheduling

            12.1 If the Borrower is in difficulty, the Lender may agree to reschedule. A rescheduled loan has a new agreement for the balance owing.

            ## 13. Credit record and use of information

            13.1 The Borrower allows the Lender to check and monitor the Borrower's credit record with any credit bureau, and to report the loan and payment record to credit bureaux, especially if the Borrower breaks this Agreement. 13.2 The Borrower agrees to be sent SMS messages about balances, instalments and arrears. 13.3 This Agreement may be scanned and kept electronically, and the Borrower agrees to that copy.

            ## 14. Notices

            14.1 The Lender chooses {{lender_address}} for notices. The Borrower chooses {{address}}. 14.2 A notice delivered by hand is received on the day of delivery, and one sent by post on the fifth working day after posting.

            ## 15. General

            15.1 This is the whole agreement and cancels all earlier agreements. 15.2 A change counts only if it is written and signed by both sides. 15.3 If the Lender allows extra time or does not insist on a term, it does not give up its rights. 15.4 If any part is not valid, the rest stays in force. 15.5 The Lender may pass its rights under this Agreement to another person. 15.6 This Agreement is governed by the laws of Zimbabwe.

            ## Repayment schedule

            {{schedule}}

            ## Signatures

            {{signatures}}
            """;

    private LoanAgreementText() {
    }
}
