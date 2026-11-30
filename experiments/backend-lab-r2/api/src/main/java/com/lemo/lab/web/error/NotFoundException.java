package com.lemo.lab.web.error;

/** 契约 §3：帖子不存在/不可见 -> 404 {"error":{"code":"not_found",...}}。 */
public class NotFoundException extends RuntimeException {

    public NotFoundException(String message) {
        super(message);
    }
}
