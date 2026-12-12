package com.telaccount.accounting.platform.web;

import com.telaccount.accounting.platform.logging.LogService;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.http.converter.HttpMessageNotReadableException;

import java.util.stream.Collectors;

@RestControllerAdvice
class ApiExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);
    private final LogService logs;

    ApiExceptionHandler(LogService logs) {
        this.logs = logs;
    }

    @ExceptionHandler(ApiException.class)
    ProblemDetail api(ApiException e) {
        return problem(e.status(), e.getMessage());
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ProblemDetail invalid(MethodArgumentNotValidException e) {
        return problem(HttpStatus.BAD_REQUEST, e.getBindingResult().getFieldErrors().stream()
                .map(f -> f.getField() + " " + f.getDefaultMessage()).collect(Collectors.joining(", ")));
    }

    @ExceptionHandler({HttpMessageNotReadableException.class, MethodArgumentTypeMismatchException.class})
    ProblemDetail unreadable(Exception e) {
        return problem(HttpStatus.BAD_REQUEST, "The request could not be read" + hint(e));
    }

    /** Says which field was wrong, without repeating what was sent, so a person can fix it. */
    private static String hint(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            String m = String.valueOf(t.getMessage());
            java.util.regex.Matcher missing = java.util.regex.Pattern.compile("Missing required creator property '([A-Za-z0-9_.]+)'").matcher(m);
            if (missing.find()) {
                return ": the field " + missing.group(1) + " is missing";
            }
            if (t instanceof tools.jackson.core.JacksonException je && !je.getPath().isEmpty()) {
                String path = je.getPath().stream().map(r -> r.getPropertyName() != null ? r.getPropertyName() : "[" + r.getIndex() + "]").collect(Collectors.joining(".")).replace(".[", "[");
                return ": the field " + path + " has the wrong kind of value, or is missing";
            }
            if (m.contains("Required request body is missing")) {
                return ": nothing was sent";
            }
        }
        return "";
    }

    @ExceptionHandler(AccessDeniedException.class)
    ProblemDetail denied(AccessDeniedException e) {
        return problem(HttpStatus.FORBIDDEN, "You do not have permission for this action");
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    ProblemDetail conflict(DataIntegrityViolationException e) {
        return problem(HttpStatus.CONFLICT, "This record duplicates or is still used by another record");
    }

    @ExceptionHandler(Exception.class)
    ProblemDetail unexpected(Exception e, HttpServletRequest request) {
        if (e instanceof ErrorResponse r) {
            return problem(r.getStatusCode(), r.getBody().getDetail());
        }
        String reference = logs.serverError(e, request.getMethod() + " " + request.getRequestURI());
        log.error("Unhandled error {}", reference, e);
        return problem(HttpStatus.INTERNAL_SERVER_ERROR, "Something went wrong. Reference: " + reference);
    }

    private static ProblemDetail problem(HttpStatusCode status, String detail) {
        return ProblemDetail.forStatusAndDetail(status, detail);
    }
}
