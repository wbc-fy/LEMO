package com.lemo.lab.model;

/**
 * 契约 §3 的三种排序：lastReply / newest / hot。
 *
 * <p>SQL 固定为 {@code pinned DESC, k1 DESC, k2 DESC, id DESC}：
 * <ul>
 *   <li>lastReply: k1 = last_reply_time，k2 无（游标中恒 0），id 兜底；</li>
 *   <li>newest: k1 = time，k2 无（游标中恒 0），id 兜底；</li>
 *   <li>hot: k1 = replies_count，k2 = likes，id 兜底。</li>
 * </ul>
 */
public enum SortKey {
    LAST_REPLY("lastReply"),
    NEWEST("newest"),
    HOT("hot");

    private final String wireName;

    SortKey(String wireName) {
        this.wireName = wireName;
    }

    public String wireName() {
        return wireName;
    }

    /** @return 对应的排序枚举，未知返回 null（由调用方转 400）。 */
    public static SortKey fromWireName(String value) {
        for (SortKey key : values()) {
            if (key.wireName.equals(value)) {
                return key;
            }
        }
        return null;
    }
}
