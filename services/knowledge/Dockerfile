# LEMO 知识服务（P1-B）——只含代码与锁定依赖；模型权重不随镜像下载。
# 模型目录由 compose 只读挂载（/models），必须含 MANIFEST.json 与固定 revision 的权重。
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    KNOWLEDGE_DB=/data/knowledge.db

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY knowledge ./knowledge
COPY cli.py ./
COPY corpus ./corpus

RUN useradd --create-home --uid 10001 lemo \
    && mkdir -p /data /models /release \
    && chown -R lemo:lemo /data /models /release /app
USER lemo

VOLUME ["/data"]
EXPOSE 8091

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import json,urllib.request; d=json.load(urllib.request.urlopen('http://127.0.0.1:8091/healthz', timeout=3)); raise SystemExit(0 if d.get('status')=='ok' else 1)"

# 只监听容器网络；compose 不发布宿主端口。
CMD ["uvicorn", "--factory", "knowledge.api:create_app", "--host", "0.0.0.0", "--port", "8091"]
