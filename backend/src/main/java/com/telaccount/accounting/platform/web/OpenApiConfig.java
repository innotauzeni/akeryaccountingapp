package com.telaccount.accounting.platform.web;

import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.media.IntegerSchema;
import io.swagger.v3.oas.models.parameters.Parameter;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import org.springdoc.core.customizers.OperationCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** The API as Swagger shows it. Served only when springdoc is switched on (see application.yml). */
@Configuration
class OpenApiConfig {
    @Bean
    OpenAPI api() {
        return new OpenAPI()
                .info(new Info().title("Akery Accounting API").version("1").description("""
                        1. Call **POST /api/public/login** with your email or username and password.
                        2. Copy `accessToken` from the answer, press **Authorize** and paste it.
                        3. Most calls work on one company: get your ids from **GET /api/me** and enter them as `X-Company-Id`
                           and, to create anything, `X-Branch-Id`."""))
                .components(new Components().addSecuritySchemes("token",
                        new SecurityScheme().type(SecurityScheme.Type.HTTP).scheme("bearer").bearerFormat("JWT")))
                .addSecurityItem(new SecurityRequirement().addList("token"));
    }

    /** The two headers that say which company and branch a call is about. */
    @Bean
    OperationCustomizer contextHeaders() {
        return (operation, handler) -> operation
                .addParametersItem(header("X-Company-Id", "Company to work in"))
                .addParametersItem(header("X-Branch-Id", "Branch to work in; leave empty to view all branches"));
    }

    private static Parameter header(String name, String description) {
        return new Parameter().in("header").name(name).description(description).required(false).schema(new IntegerSchema().format("int64"));
    }
}
