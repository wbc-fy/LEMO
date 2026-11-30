package com.lemo.lab.web.error;

/** 契约 §3：缺 header / 凭据错误 -> 401 {"error":{"code":"unauthorized",...}}。 */
public class UnauthorizedException extends RuntimeException {

    public UnauthorizedException(String message) {
        super(message);
    }
}
