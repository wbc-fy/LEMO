// PB 标准帖子记录和 ASCII 文件名。旧数据或其它格式保留原有文件直链。
export function validPostCover(id: string, file: string) {
  return /^[a-z0-9]{15}$/.test(id) && /^[a-z0-9_-][a-z0-9_.-]{0,199}\.(?:webp|jpe?g|png)$/i.test(file);
}
