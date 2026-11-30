package com.lemo.lab.web;

import com.lemo.lab.model.SortKey;
import com.lemo.lab.web.error.BadRequestException;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** ForumParams 纯单元测试：limit/sort/category 校验（不依赖 DB/Spring 上下文）。 */
class ForumParamsTest {

    @Test
    void defaultsWhenArgsMissing() {
        ForumParams params = ForumParams.parse(null, null, null, null);

        assertThat(params.category()).isEmpty();
        assertThat(params.sort()).isEqualTo(SortKey.LAST_REPLY);
        assertThat(params.limit()).isEqualTo(20);
        assertThat(params.hasCursor()).isFalse();
    }

    @Test
    void acceptsValidLimitsAndKeepsCursor() {
        assertThat(ForumParams.parse("", "lastReply", "1", "").limit()).isEqualTo(1);
        assertThat(ForumParams.parse("", "lastReply", "50", "").limit()).isEqualTo(50);
        assertThat(ForumParams.parse("", "lastReply", "20", "abc").hasCursor()).isTrue();
        assertThat(ForumParams.parse("", "lastReply", "20", "abc").cursor()).isEqualTo("abc");
    }

    @Test
    void rejectsIllegalLimits() {
        for (String bad : new String[]{"0", "51", "-1", "abc", "1.5", "999999999999"}) {
            assertThatThrownBy(() -> ForumParams.parse("", "lastReply", bad, ""))
                    .as("limit=%s 应 400", bad)
                    .isInstanceOf(BadRequestException.class);
        }
    }

    @Test
    void acceptsKnownSorts() {
        assertThat(ForumParams.parse("", "lastReply", "20", "").sort()).isEqualTo(SortKey.LAST_REPLY);
        assertThat(ForumParams.parse("", "newest", "20", "").sort()).isEqualTo(SortKey.NEWEST);
        assertThat(ForumParams.parse("", "hot", "20", "").sort()).isEqualTo(SortKey.HOT);
        // 前后空白容忍
        assertThat(ForumParams.parse("", " hot ", "20", "").sort()).isEqualTo(SortKey.HOT);
    }

    @Test
    void rejectsUnknownSorts() {
        for (String bad : new String[]{"popular", "HOT", "Newest", "last_reply"}) {
            assertThatThrownBy(() -> ForumParams.parse("", bad, "20", ""))
                    .as("sort=%s 应 400", bad)
                    .isInstanceOf(BadRequestException.class);
        }
    }

    @Test
    void acceptsKnownCategories() {
        assertThat(ForumParams.parse(null, null, null, null).category()).isEmpty();
        assertThat(ForumParams.parse("机娘", null, null, null).category()).isEqualTo("机娘");
        assertThat(ForumParams.parse("机甲", null, null, null).category()).isEqualTo("机甲");
        assertThat(ForumParams.parse("其他", null, null, null).category()).isEqualTo("其他");
    }

    @Test
    void rejectsUnknownCategories() {
        for (String bad : new String[]{"作品展示", "全部", "misc", "机 甲"}) {
            assertThatThrownBy(() -> ForumParams.parse(bad, null, null, null))
                    .as("category=%s 应 400", bad)
                    .isInstanceOf(BadRequestException.class);
        }
    }
}
