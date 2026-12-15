# 方骏宏｜项目作品集

四个可以在本机运行的项目，围绕大模型推理成本、自然语言推荐、配送协作和 3D 交互。各项目目录包含源码、启动方式、演示截图和关键实现说明。

| 项目 | 实现内容 | 技术 |
| --- | --- | --- |
| [TokenLens](tokenlens/) | 回放公开推理请求，比较不同费率下的费用，检查用量突增和预算。 | MySQL、FastAPI、React、TypeScript、ECharts |
| [气味索引](scent-index/) | 把自然语言转为选香条件，检索气味词库，并比较不同条件下的前三项推荐。 | Python、Chat Completions 兼容接口、JavaScript、Canvas |
| [上海配送协同台](shanghai-dispatch/) | 商户、骑手和客户共享订单时间线。出餐推迟或发生异常时，更新 ETA 区间并保留最初承诺。 | Python、SQLite、JavaScript、OpenStreetMap、Dijkstra |
| [八条的午后](eightbars-afternoon/) | 在可交互的 3D 房间里通过点击引导猫咪走路、跳跃、追球和换装。 | Three.js、WebGL、JavaScript、localStorage |

## TokenLens

[![TokenLens 推理用量总览](tokenlens/docs/1440.png)](tokenlens/)

用 Microsoft Azure 公开的 28,185 条推理记录，比较代码补全和对话的输入输出结构。费用由示例价格推算。另用 10 万条模拟记录验证索引效果，五分钟窗口查询的本机中位耗时从 23.447 ms 降至 0.381 ms。[数据来源、运行方式和复现实验](tokenlens/README.md)

## 气味索引

[![气味索引选香页面](scent-index/网站桌面.png)](scent-index/)

词库包含 156 个中文气味词条和 420 条公开原料描述。自建试评中，加入显式偏好后 NDCG@3 从 0.467 升到 0.824，情绪信号在这批样本上未带来额外提升。可直接试用本地规则，也可在本机配置兼容 API。工具调用和故障回退已用模拟接口验证。[运行与评估说明](scent-index/README.md)

## 上海配送协同台

[![上海配送协同台的订单、地图和时间线](shanghai-dispatch/docs/dispatch.png)](shanghai-dispatch/)

从配送时常遇到的等餐和异常上报切入，使用订单版本及请求 ID 处理多端的重复操作和旧页面提交。上海杨浦的街道来自 OSM，订单与路况使用模拟数据。90 条模拟留出样本上的 ETA 平均绝对误差从 6.80 分钟降至 1.77 分钟。[运行与验证说明](shanghai-dispatch/README.md)

## 八条的午后

[![八条的午后 3D 房间](eightbars-afternoon/docs/实机房间.png)](eightbars-afternoon/)

源于 C++／EasyX 课程项目。网页版本用 Three.js 搭建房间与猫咪，将跳跃拆成起跳和落地动作，支持全景、跟拍和特写镜头，照料进度和配饰会保存在浏览器里。[操作与代码说明](eightbars-afternoon/README.md)

[第三方数据与素材署名](THIRD_PARTY_NOTICES.md)
