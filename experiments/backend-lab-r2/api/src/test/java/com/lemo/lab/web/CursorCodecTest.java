package com.lemo.lab.web;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lemo.lab.model.CursorPayload;
import com.lemo.lab.model.SortKey;
import com.lemo.lab.web.error.BadRequestException;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** CursorCodec 纯单元测试（不依赖 DB/Spring 上下文）。 */
class CursorCodecTest {

    private final CursorCodec codec = new CursorCodec(new ObjectMapper());

    @Test
    void lastReplyRoundTripAndBinding() {
        CursorPayload payload = new CursorPayload(
                1, "lastReply", "", 0, "2026-02-01T00:00:00.000Z", 0L, 123L);

        String encoded = codec.encode(payload);

        // base64url 且无填充
        assertThat(encoded).doesNotContain("=", "+", "/");

        CursorPayload decoded = codec.decode(encoded);
        assertThat(decoded).isEqualTo(payload);
        assertThatCode(() -> codec.requireBinding(decoded, SortKey.LAST_REPLY, ""))
                .doesNotThrowAnyException();
    }

    @Test
    void hotRoundTripAndBinding() {
        CursorPayload payload = new CursorPayload(
                1, "hot", "机甲", 1, "137", 45L, 900L);

        CursorPayload decoded = codec.decode(codec.encode(payload));

        assertThat(decoded).isEqualTo(payload);
        assertThatCode(() -> codec.requireBinding(decoded, SortKey.HOT, "机甲"))
                .doesNotThrowAnyException();
    }

    @Test
    void garbageIsRejected() {
        assertThatThrownBy(() -> codec.decode("not-base64-@@@"))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> codec.decode(""))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> codec.decode("null"))
                .isInstanceOf(BadRequestException.class);
    }

    @Test
    void nonJsonPayloadIsRejected() {
        String encoded = base64Url("hello, not json");
        assertThatThrownBy(() -> codec.decode(encoded))
                .isInstanceOf(BadRequestException.class);
    }

    @Test
    void tamperedVersionSortOrSortKeyIsRejected() {
        String good = "{\"v\":1,\"s\":\"lastReply\",\"c\":\"\",\"p\":0,"
                + "\"k1\":\"2026-02-01T00:00:00.000Z\",\"k2\":0,\"id\":123}";

        assertThatThrownBy(() -> codec.decode(base64Url(good.replace("\"v\":1", "\"v\":2"))))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> codec.decode(base64Url(good.replace("\"lastReply\"", "\"popular\""))))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> codec.decode(base64Url(good.replace(
                "2026-02-01T00:00:00.000Z", "not-a-time"))))
                .isInstanceOf(BadRequestException.class);
        // 时间排序的 k2 必须为 0
        assertThatThrownBy(() -> codec.decode(base64Url(good.replace("\"k2\":0", "\"k2\":7"))))
                .isInstanceOf(BadRequestException.class);
        // pinned 位只能是 0/1
        assertThatThrownBy(() -> codec.decode(base64Url(good.replace("\"p\":0", "\"p\":2"))))
                .isInstanceOf(BadRequestException.class);
    }

    @Test
    void crossSortIsRejected() {
        CursorPayload lastReply = new CursorPayload(
                1, "lastReply", "", 0, "2026-02-01T00:00:00.000Z", 0L, 123L);
        CursorPayload decoded = codec.decode(codec.encode(lastReply));

        assertThatThrownBy(() -> codec.requireBinding(decoded, SortKey.NEWEST, ""))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> codec.requireBinding(decoded, SortKey.HOT, ""))
                .isInstanceOf(BadRequestException.class);
    }

    @Test
    void crossCategoryIsRejected() {
        CursorPayload meiJia = new CursorPayload(
                1, "newest", "机甲", 0, "2026-02-01T00:00:00.000Z", 0L, 123L);
        CursorPayload decoded = codec.decode(codec.encode(meiJia));

        assertThatThrownBy(() -> codec.requireBinding(decoded, SortKey.NEWEST, "机娘"))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> codec.requireBinding(decoded, SortKey.NEWEST, ""))
                .isInstanceOf(BadRequestException.class);
    }

    private static String base64Url(String value) {
        return Base64.getUrlEncoder().withoutPadding()
                .encodeToString(value.getBytes(StandardCharsets.UTF_8));
    }
}
