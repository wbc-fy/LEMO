package com.lemo.lab.web.error;

/** 契约 §3：参数/cursor 非法 -> 400 {"error":{"code":"bad_request",...}}。 */
public class BadRequestException extends RuntimeException {

    public BadRequestException(String message) {
        super(message);
    }
}
