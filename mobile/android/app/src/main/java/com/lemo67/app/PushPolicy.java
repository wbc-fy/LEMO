package com.lemo67.app;

final class PushPolicy {
    private PushPolicy() {}
    static boolean allowed(String event, long until, long now) {
        return "inbox".equals(event) && until > now;
    }
}
