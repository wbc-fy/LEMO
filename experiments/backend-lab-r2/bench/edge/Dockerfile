FROM alpine:latest
# 3 Mbps 出口模拟：在边缘代理的 eth0 上做 egress 整形，再转发到实验组/对照组。
# 需要 cap_add: NET_ADMIN（见 compose.yaml 的 edge 服务）。
RUN apk add --no-cache iproute2 socat
COPY entry.sh /edge.sh
RUN chmod +x /edge.sh
ENTRYPOINT ["/edge.sh"]
