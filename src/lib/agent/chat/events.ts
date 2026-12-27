/** 客户端停止接收时，服务端仍需保存回答、结算并释放并发槽。 */
export function chatEvents(controller: ReadableStreamDefaultController<Uint8Array>) {
  const encoder = new TextEncoder();
  let closed = false;
  const send = (event: string, data: unknown) => {
    if (closed) return;
    try {
      controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
    } catch {
      closed = true; // 客户端已断开：停止写入，但落库与计数清理照常
    }
  };
  function close() {
    if (closed) return;
    closed = true;
    try { controller.close(); } catch { /* 客户端已取消 */ }
  }
  return { send, close };
}

export function chatResponse(stream: ReadableStream<Uint8Array>) {
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
