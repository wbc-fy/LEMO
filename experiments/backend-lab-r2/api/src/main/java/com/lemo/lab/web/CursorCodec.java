package com.lemo.lab.web;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lemo.lab.model.CursorPayload;
import com.lemo.lab.model.SortKey;
import com.lemo.lab.support.LabTime;
import com.lemo.lab.web.error.BadRequestException;
import org.springframework.stereotype.Component;

import java.util.Base64;

/**
 * 游标编解码（契约 §3）：base64url（无填充）的 JSON。
 *
 * <p>格式：{@code {"v":1,"s":"lastReply","c":"","p":0,"k1":"2026-..","k2":0,"id":123}}；
 * 游标绑定 sort/category，跨条件复用或结构损坏一律 400。
 */
@Component
public class CursorCodec {

    private static final Base64.Encoder ENCODER = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder DECODER = Base64.getUrlDecoder();

    private final ObjectMapper objectMapper;

    public CursorCodec(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    public String encode(CursorPayload payload) {
        try {
            return ENCODER.encodeToString(objectMapper.writeValueAsBytes(payload));
        } catch (Exception e) {
            throw new IllegalStateException("cursor 编码失败", e);
        }
    }

    /** 解码并做结构校验；任何损坏/篡改（版本、sort、排序键格式）都抛 400。 */
    public CursorPayload decode(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new BadRequestException("cursor 不能为空");
        }
        byte[] json;
        try {
            json = DECODER.decode(raw.trim());
        } catch (IllegalArgumentException e) {
            throw new BadRequestException("无法解析 cursor");
        }
        CursorPayload payload;
        try {
            payload = objectMapper.readValue(json, CursorPayload.class);
        } catch (Exception e) {
            throw new BadRequestException("无法解析 cursor");
        }
        validate(payload);
        return payload;
    }

    /** 游标必须与本次请求的 sort/category 一致，否则 400。 */
    public void requireBinding(CursorPayload payload, SortKey sort, String category) {
        if (!payload.s().equals(sort.wireName()) || !payload.c().equals(category)) {
            throw new BadRequestException("cursor 与 sort/category 不匹配");
        }
    }

    private static void validate(CursorPayload p) {
        if (p.v() != 1) {
            throw new BadRequestException("不支持的 cursor 版本");
        }
        SortKey sort = SortKey.fromWireName(p.s());
        if (sort == null) {
            throw new BadRequestException("cursor sort 非法");
        }
        if (p.c() == null) {
            throw new BadRequestException("cursor 缺少 category");
        }
        if (p.p() != 0 && p.p() != 1) {
            throw new BadRequestException("cursor pinned 位非法");
        }
        if (p.k1() == null || p.k1().isBlank()) {
            throw new BadRequestException("cursor 缺少排序键");
        }
        if (sort == SortKey.HOT) {
            try {
                long k1 = Long.parseLong(p.k1());
                if (k1 < 0 || k1 > Integer.MAX_VALUE) {
                    throw new NumberFormatException("out of range");
                }
                if (p.k2() < 0 || p.k2() > Integer.MAX_VALUE) {
                    throw new NumberFormatException("out of range");
                }
            } catch (NumberFormatException e) {
                throw new BadRequestException("cursor 排序键非法");
            }
        } else {
            try {
                LabTime.parseIso(p.k1());
            } catch (RuntimeException e) {
                throw new BadRequestException("cursor 排序键非法");
            }
            if (p.k2() != 0) {
                throw new BadRequestException("cursor 排序键非法");
            }
        }
    }
}
