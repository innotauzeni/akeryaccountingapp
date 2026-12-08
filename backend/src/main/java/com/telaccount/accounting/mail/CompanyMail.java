package com.telaccount.accounting.mail;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.stereotype.Service;

import java.util.List;

/** One message from the company's own mail server, for other parts of the system. */
@Service
public class CompanyMail {
    private final MailService mail;

    CompanyMail(MailService mail) {
        this.mail = mail;
    }

    public void send(String to, String subject, String text) {
        MailService.Config config = mail.config(RequestContext.get().companyId()).filter(MailService.Config::active)
                .orElseThrow(() -> ApiException.bad("Set up your company's email first under Settings > Email Configuration"));
        try {
            mail.send(config, List.of(to), subject, text);
        } catch (ApiException e) {
            throw e;
        } catch (RuntimeException e) {
            throw ApiException.bad("The message could not be sent. Check Settings > Email Configuration");
        }
    }
}
