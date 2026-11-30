package com.lemo.lab.model;

/** 点赞响应：{@code {"liked":true,"likeCount":13}}，likeCount 为事务内读取的权威值。 */
public record LikeResult(boolean liked, int likeCount) {
}
