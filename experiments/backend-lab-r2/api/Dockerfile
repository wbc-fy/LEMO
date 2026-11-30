# ============================================================
# LEMO backend-lab API —— 多阶段构建
# 注意：不写 `# syntax=docker/dockerfile:1`（受限网络下会绕过镜像源直连 docker.io）
# ============================================================
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /app

# 先单独解析依赖，利用层缓存；go-offline 失败不致命，package 阶段会再拉取
COPY pom.xml ./
RUN mvn -B -q -DskipTests dependency:go-offline || true

COPY src ./src
RUN mvn -B -q -DskipTests package

FROM eclipse-temurin:21-jre
WORKDIR /app

# Compose 通过 JAVA_TOOL_OPTIONS 追加 -XX:+ExitOnOutOfMemoryError；此处只固定基线
COPY --from=build /app/target/api.jar /app/api.jar

EXPOSE 8080
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=55", "-jar", "/app/api.jar"]
