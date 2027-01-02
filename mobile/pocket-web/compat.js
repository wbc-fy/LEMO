// WebView 由设备单独升级。编译语法降级不会补齐运行时的内置方法。
// 在导入站点模块之前安装，模型库在模块初始化和首批卡片渲染时就会用到。
function provide(target, name, value) {
  if (typeof target[name] !== "function") {
    Object.defineProperty(target, name, {value, configurable:true, writable:true});
  }
}

provide(Object, "hasOwn", function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
});

function at(index) {
  const i = Math.trunc(index) || 0;
  const n = i < 0 ? this.length + i : i;
  return n < 0 || n >= this.length ? undefined : this[n];
}
provide(Array.prototype, "at", at);
provide(String.prototype, "at", at);
provide(Array.prototype, "toSorted", function toSorted(compare) {
  return Array.from(this).sort(compare);
});
provide(String.prototype, "replaceAll", function replaceAll(search, replacement) {
  if (search instanceof RegExp) {
    if (!search.global) throw new TypeError("replaceAll requires a global regular expression");
    return this.replace(search, replacement);
  }
  const literal = String(search).replace(/[.*+?^$|{}()[\]\\]/g, "\\$&");
  return this.replace(new RegExp(literal, "g"), replacement);
});
