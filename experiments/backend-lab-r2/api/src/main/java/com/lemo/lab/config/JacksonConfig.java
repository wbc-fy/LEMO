package com.lemo.lab.config;

import org.springframework.boot.autoconfigure.jackson.Jackson2ObjectMapperBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.time.Instant;

/** 统一 Jackson 时间输出：UTC、ISO-8601、固定毫秒 3 位。 */
@Configuration
public class JacksonConfig {

    @Bean
    public Jackson2ObjectMapperBuilderCustomizer labInstantCustomizer() {
        return builder -> builder.serializerByType(Instant.class, new InstantIsoSerializer());
    }
}
