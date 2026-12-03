/** 回车提交。Safari 在输入法确认事件上可能只保留 keyCode 229。 */
export function shouldSubmitOnEnter(event: {
  key: string;
  shiftKey: boolean;
  nativeEvent: { isComposing: boolean; keyCode: number };
}): boolean {
  return event.key === "Enter" && !event.shiftKey &&
    !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229;
}
