package com.lemo.lab.model;

import java.util.List;

/** 分页响应：{@code {"items":[...],"nextCursor":null}}（契约 §3）。 */
public record PageResponse(List<PostItem> items, String nextCursor) {
}
