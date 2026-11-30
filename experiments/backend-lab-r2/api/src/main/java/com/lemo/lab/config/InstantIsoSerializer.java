package com.lemo.lab.config;

import com.fasterxml.jackson.core.JsonGenerator;
import com.fasterxml.jackson.databind.JsonSerializer;
import com.fasterxml.jackson.databind.SerializerProvider;
import com.lemo.lab.support.LabTime;

import java.io.IOException;
import java.time.Instant;

/**
 * 契约要求时间统一 UTC ISO-8601 毫秒 3 位（{@code .000Z}），
 * Jackson 默认 ISO_INSTANT 会省略零毫秒，故固定格式化。
 */
public class InstantIsoSerializer extends JsonSerializer<Instant> {

    @Override
    public void serialize(Instant value, JsonGenerator gen, SerializerProvider serializers) throws IOException {
        gen.writeString(LabTime.format(value));
    }
}
