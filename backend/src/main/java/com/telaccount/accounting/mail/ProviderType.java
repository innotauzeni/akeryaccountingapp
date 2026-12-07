package com.telaccount.accounting.mail;

import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.BiFunction;

/**
 * Every supported way of sending. Each provider states the fields its setup form needs, and builds the HTTPS request
 * for one message. SMTP types are sent by the mail library instead.
 */
public enum ProviderType {
    NHUME("Nhume", List.of(secret("apiKey", "API key")), (s, m) -> json("https://api.nhume.co.zw/api/v1/send",
            Map.of("Authorization", "Bearer " + s.get("apiKey"), "Accept", "application/json"),
            map("from", m.from(), "from_name", m.fromName(), "reply_to", m.replyTo(), "to", m.to(),
                    "subject", m.subject(), "html", m.html(), "text", m.text()))),
    SENDGRID("SendGrid", List.of(secret("apiKey", "API key")), (s, m) -> json("https://api.sendgrid.com/v3/mail/send",
            Map.of("Authorization", "Bearer " + s.get("apiKey")),
            map("personalizations", List.of(Map.of("to", List.of(Map.of("email", m.to())))), "from", person(m, "email", "name"),
                    "reply_to", m.replyTo() == null ? null : Map.of("email", m.replyTo()), "subject", m.subject(),
                    "content", List.of(Map.of("type", "text/plain", "value", m.text()), Map.of("type", "text/html", "value", m.html()))))),
    RESEND("Resend", List.of(secret("apiKey", "API key")), (s, m) -> json("https://api.resend.com/emails",
            Map.of("Authorization", "Bearer " + s.get("apiKey")),
            map("from", m.sender(), "to", List.of(m.to()), "reply_to", m.replyTo(), "subject", m.subject(), "text", m.text(), "html", m.html()))),
    POSTMARK("Postmark", List.of(secret("apiKey", "Server API token")), (s, m) -> json("https://api.postmarkapp.com/email",
            Map.of("X-Postmark-Server-Token", s.get("apiKey"), "Accept", "application/json"),
            map("From", m.sender(), "To", m.to(), "ReplyTo", m.replyTo(), "Subject", m.subject(), "TextBody", m.text(), "HtmlBody", m.html()))),
    BREVO("Brevo (Sendinblue)", List.of(secret("apiKey", "API key")), (s, m) -> json("https://api.brevo.com/v3/smtp/email",
            Map.of("api-key", s.get("apiKey")),
            map("sender", person(m, "email", "name"), "to", List.of(Map.of("email", m.to())),
                    "replyTo", m.replyTo() == null ? null : Map.of("email", m.replyTo()), "subject", m.subject(),
                    "textContent", m.text(), "htmlContent", m.html()))),
    MAILGUN("Mailgun", List.of(secret("apiKey", "API key"), field("domain", "Sending domain"), select("region", "Region", "US", "EU")),
            (s, m) -> {
                String host = "EU".equals(s.get("region")) ? "https://api.eu.mailgun.net" : "https://api.mailgun.net";
                Map<String, String> form = new LinkedHashMap<>(Map.of("from", m.sender(), "to", m.to(), "subject", m.subject(),
                        "text", m.text(), "html", m.html()));
                if (m.replyTo() != null) {
                    form.put("h:Reply-To", m.replyTo());
                }
                return new Request(host + "/v3/" + s.get("domain") + "/messages",
                        Map.of("Authorization", basic("api", s.get("apiKey"))), form, null, "multipart/form-data");
            }),
    MAILJET("Mailjet", List.of(secret("apiKey", "API key"), secret("apiSecret", "Secret key")), (s, m) -> json("https://api.mailjet.com/v3.1/send",
            Map.of("Authorization", basic(s.get("apiKey"), s.get("apiSecret"))),
            Map.of("Messages", List.of(map("From", person(m, "Email", "Name"), "To", List.of(Map.of("Email", m.to())),
                    "ReplyTo", m.replyTo() == null ? null : Map.of("Email", m.replyTo()),
                    "Subject", m.subject(), "TextPart", m.text(), "HTMLPart", m.html()))))),
    MAILERSEND("MailerSend", List.of(secret("apiKey", "API token")), (s, m) -> json("https://api.mailersend.com/v1/email",
            Map.of("Authorization", "Bearer " + s.get("apiKey")),
            map("from", person(m, "email", "name"), "to", List.of(Map.of("email", m.to())), "subject", m.subject(),
                    "reply_to", replyObject(m), "text", m.text(), "html", m.html()))),
    SPARKPOST("SparkPost", List.of(secret("apiKey", "API key"), select("region", "Region", "US", "EU")), (s, m) -> json(
            ("EU".equals(s.get("region")) ? "https://api.eu.sparkpost.com" : "https://api.sparkpost.com") + "/api/v1/transmissions",
            Map.of("Authorization", s.get("apiKey")),
            Map.of("recipients", List.of(Map.of("address", Map.of("email", m.to()))),
                    "content", map("from", person(m, "email", "name"), "reply_to", m.replyTo(), "subject", m.subject(), "text", m.text(), "html", m.html())))),
    SMTP2GO("SMTP2GO", List.of(secret("apiKey", "API key")), (s, m) -> json("https://api.smtp2go.com/v3/email/send",
            Map.of("X-Smtp2go-Api-Key", s.get("apiKey")),
            map("sender", m.sender(), "to", List.of(m.to()), "subject", m.subject(), "text_body", m.text(), "html_body", m.html(),
                    "custom_headers", m.replyTo() == null ? null : List.of(Map.of("header", "Reply-To", "value", m.replyTo()))))),
    ZEPTOMAIL("Zoho ZeptoMail", List.of(secret("apiKey", "Send mail token"),
            new Field("url", "Send address (as your ZeptoMail console shows it)", "text", false, "https://cpaas.zoho.com/v1.1/email", null)),
            (s, m) -> json(s.get("url"),
            Map.of("Authorization", "Zoho-enczapikey " + s.get("apiKey"), "Accept", "application/json"),
            map("from", person(m, "address", "name"), "to", List.of(Map.of("email_address", Map.of("address", m.to()))),
                    "reply_to", m.replyTo() == null ? null : List.of(Map.of("address", m.replyTo())),
                    "subject", m.subject(), "textbody", m.text(), "htmlbody", m.html()))),
    ELASTICEMAIL("Elastic Email", List.of(secret("apiKey", "API key")), (s, m) -> json("https://api.elasticemail.com/v4/emails/transactional",
            Map.of("X-ElasticEmail-ApiKey", s.get("apiKey")),
            Map.of("Recipients", Map.of("To", List.of(m.to())),
                    "Content", map("From", m.sender(), "ReplyTo", m.replyTo(), "Subject", m.subject(),
                            "Body", List.of(Map.of("ContentType", "PlainText", "Content", m.text()), Map.of("ContentType", "HTML", "Content", m.html())))))),
    MANDRILL("Mailchimp Transactional (Mandrill)", List.of(secret("apiKey", "API key")), (s, m) -> json("https://mandrillapp.com/api/1.0/messages/send", Map.of(),
            Map.of("key", s.get("apiKey"), "message", map("from_email", m.from(), "from_name", m.fromName(),
                    "to", List.of(Map.of("email", m.to())), "subject", m.subject(), "text", m.text(), "html", m.html(),
                    "headers", m.replyTo() == null ? null : Map.of("Reply-To", m.replyTo()))))),
    MAILTRAP("Mailtrap", List.of(secret("apiKey", "API token")), (s, m) -> json("https://send.api.mailtrap.io/api/send",
            Map.of("Authorization", "Bearer " + s.get("apiKey")),
            map("from", person(m, "email", "name"), "to", List.of(Map.of("email", m.to())), "subject", m.subject(),
                    "reply_to", replyObject(m), "text", m.text(), "html", m.html()))),
    SMTP("SMTP server (any provider)", smtpFields(""), null),
    AMAZON_SES("Amazon SES (SMTP)", smtpFields("email-smtp.us-east-1.amazonaws.com"), null),
    GMAIL("Gmail / Google Workspace", smtpFields("smtp.gmail.com"), null),
    MICROSOFT365("Outlook / Microsoft 365", smtpFields("smtp.office365.com"), null),
    ZOHO("Zoho Mail", smtpFields("smtp.zoho.com"), null),
    CUSTOM_API("Custom API (any other service)", List.of(field("url", "Send address (https://…)"),
            field("headerName", "Key header, e.g. Authorization"), secret("headerValue", "Header value, e.g. Bearer abc123"),
            area("body", "JSON body with {{to}} {{from}} {{fromName}} {{subject}} {{text}} {{html}}")), null);

    public record Field(String key, String label, String type, boolean secret, String value, List<String> options) {
    }

    public record Message(String from, String fromName, String replyTo, String to, String subject, String text, String html) {
        String sender() {
            return fromName == null || fromName.isBlank() ? from : fromName.replaceAll("[\"<>\r\n]", "") + " <" + from + ">";
        }
    }

    /** body is JSON when form is null. */
    public record Request(String url, Map<String, String> headers, Map<String, String> form, Object body, String contentType) {
    }

    public final String label;
    public final List<Field> fields;
    private final BiFunction<Map<String, String>, Message, Request> builder;

    ProviderType(String label, List<Field> fields, BiFunction<Map<String, String>, Message, Request> builder) {
        this.label = label;
        this.fields = fields;
        this.builder = builder;
    }

    public boolean isSmtp() {
        return builder == null && this != CUSTOM_API;
    }

    Request request(Map<String, String> settings, Message message) {
        return builder.apply(settings, message);
    }

    private static Field secret(String key, String label) {
        return new Field(key, label, "password", true, null, null);
    }

    private static Field field(String key, String label) {
        return new Field(key, label, "text", false, null, null);
    }

    private static Field area(String key, String label) {
        return new Field(key, label, "textarea", false,
                "{\"from\": \"{{from}}\", \"to\": \"{{to}}\", \"subject\": \"{{subject}}\", \"message\": \"{{html}}\"}", null);
    }

    private static Field select(String key, String label, String... options) {
        return new Field(key, label, "select", false, options[0], List.of(options));
    }

    private static List<Field> smtpFields(String host) {
        return List.of(new Field("host", "SMTP host", "text", false, host, null), new Field("port", "Port", "number", false, "587", null),
                new Field("security", "Security", "select", false, "STARTTLS", List.of("STARTTLS", "SSL", "NONE")),
                new Field("username", "Username", "text", false, null, null), secret("password", "Password"));
    }

    private static String basic(String user, String password) {
        return "Basic " + Base64.getEncoder().encodeToString((user + ":" + password).getBytes(StandardCharsets.UTF_8));
    }

    /** Like Map.of, but keeps order and leaves out null values. */
    private static Map<String, Object> map(Object... pairs) {
        Map<String, Object> result = new LinkedHashMap<>();
        for (int i = 0; i < pairs.length; i += 2) {
            if (pairs[i + 1] != null) {
                result.put((String) pairs[i], pairs[i + 1]);
            }
        }
        return result;
    }

    private static Map<String, Object> person(Message m, String email, String name) {
        return map(email, m.from(), name, m.fromName());
    }

    private static Map<String, String> replyObject(Message m) {
        return m.replyTo() == null ? null : Map.of("email", m.replyTo());
    }

    private static Request json(String url, Map<String, String> headers, Object body) {
        return new Request(url, headers, null, body, "application/json");
    }
}
