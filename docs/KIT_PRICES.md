# 模型库国内报价

## 启用

1. 先部署 PocketBase 迁移与钩子，再更新网页。默认不发请求。在服务端环境配置 ONEBOUND_KEY 和 ONEBOUND_SECRET，重启 PocketBase。核对万邦账户的三个 item_get 接口权限、展示许可和额度。每小时第 5 分钟执行，每个启用的平台商品每轮请求一次，同一商品多个规格共用响应。先小批验证，避免超过预算或单轮运行超过一小时。
2. 在 PocketBase 超管面板的 kit_price_sources 新建记录。kit 选择对应版本，platform 选 pinduoduo、taobao 或 jd，item 填商品数字 ID，sku 填接口返回的具体规格 sku_id。核对品番、比例、整盒现货和版本后打开 enabled。不同店铺分别建记录。只跟踪已确认的规格，商品搜索链接不作为报价来源。
3. 下一轮在 kit_prices 核对 kit、hour（Unix 小时）和各平台最低分值。无库存、缺失规格、价格异常、预售定金等跳过。缺失平台的 0 表示无报价。没有任何有效报价时不写记录。失败日志只记来源记录 ID。上线前逐平台核对返回的 item.num_iid、item.skus.sku[].sku_id、price、quantity 与实物规格及页面价格。
4. 停采单条商品请关闭 enabled。清空凭据并重启可停用全部采集。回滚先还原前端和钩子，保留历史数据。反向迁移会删除两个集合，执行前备份。

## 口径

综合价为同小时已采到的最低在售规格标价，不含运费和个人券。平台缺报可能改变综合价。今日按小时，日线按北京时间末次有效样本，今日未结束时显示最新样本。涨跌幅为（当前价 − 昨收）÷ 昨收 × 100%。无昨收不计算，不补缺日。列表仅展示当前或上一小时报价。历史从启用采集起积累。

接口文档见[拼多多](https://open.onebound.cn/help/api/pinduoduo.item_get.html)、[淘宝](https://open.onebound.cn/help/api/taobao.item_get.html)、[京东](https://open.onebound.cn/help/api/jd.item_get.html)。
