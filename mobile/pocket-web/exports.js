// 只桥接用户主动导出的位图。应用没有网络权限，也不打开外部页面。
const media = window.PocketImages;
if (media) {
  const exportImage = async (blob, share) => {
    const reader = new FileReader();
    const data = await new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    if (!media.send(data, share)) throw Error("图片导出失败");
  };
  navigator.canShare = data => data.files?.length === 1;
  navigator.share = data => exportImage(data.files[0], true);
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.download || !/^(blob:|data:image)/.test(this.href)) return click.call(this);
    fetch(this.href).then(response => response.blob()).then(blob => exportImage(blob, false))
      .catch(() => alert("图片导出失败，请重试"));
  };
}
