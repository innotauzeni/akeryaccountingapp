package com.telaccount.accounting.sms;

import java.util.List;

/** Every supported way of sending an SMS. Each states the fields its set-up form needs. */
public enum SmsProviderType {
    ESOLUTIONS("eSolutions (Zimbabwe)", List.of(field("baseUrl", "Gateway address (https://…), as eSolutions gave it"), field("username", "Username"),
            secret("password", "Password"))),
    NHUME("Nhume (Zimbabwe)", List.of(secret("apiKey", "API key"), new Field("baseUrl", "API address", "text", false, "https://api.nhume.co.zw/api/v1", null))),
    TWILIO("Twilio", List.of(field("accountSid", "Account SID"), secret("authToken", "Auth token"),
            field("messagingServiceSid", "Messaging service SID (optional, used instead of a sender number)"))),
    AFRICASTALKING("Africa's Talking", List.of(field("username", "Username"), secret("apiKey", "API key"),
            new Field("environment", "Environment", "select", false, "production", List.of("production", "sandbox")))),
    CUSTOM_API("Custom API (any other gateway)", List.of(field("url", "Send address (https://…)"), field("headerName", "Key header, e.g. Authorization"),
            secret("headerValue", "Header value, e.g. Bearer abc123"),
            new Field("contentType", "Body type", "select", false, "JSON", List.of("JSON", "FORM")),
            new Field("body", "Body with {{to}} {{toPlus}} {{from}} {{text}} {{reference}}", "textarea", false,
                    "{\"from\": \"{{from}}\", \"to\": \"{{to}}\", \"message\": \"{{text}}\"}", null),
            field("successContains", "Words the reply must contain to count as sent (optional; empty means any 2xx reply)")));

    public record Field(String key, String label, String type, boolean secret, String value, List<String> options) {
    }

    public final String label;
    public final List<Field> fields;

    SmsProviderType(String label, List<Field> fields) {
        this.label = label;
        this.fields = fields;
    }

    private static Field field(String key, String label) {
        return new Field(key, label, "text", false, null, null);
    }

    private static Field secret(String key, String label) {
        return new Field(key, label, "password", true, null, null);
    }
}
