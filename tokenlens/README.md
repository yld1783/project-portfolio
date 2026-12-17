# TokenLens　大模型推理用量与成本分析

哪些请求消耗的 Token 最多？换一组价格，两个项目的成本排名会变吗？TokenLens 读取公开推理记录，在本机重算费用。无需模型密钥，也不会向模型发送请求。

![桌面用量总览](docs/1440.png)

## 一次可以复算的比较

用同一套示例单价计算，每百万输入 Token 3 美元、输出 12 美元。输入与输出长度来自 Microsoft Azure 的公开请求记录，价格是实验假设，所有美元数值均为推算。

| 样本 | 请求数 | 输入 Token | 输出 Token | 估算总额 USD | 估算每千次 USD |
| --- | ---: | ---: | ---: | ---: | ---: |
| 代码补全 | 8,819 | 18,059,974 | 245,896 | 57.1307 | 6.4781 |
| 对话 | 19,366 | 22,361,870 | 4,088,665 | 116.1496 | 5.9976 |

对话总额约为代码补全的两倍，但每千次请求少花约 0.48 美元。代码补全的单次输入更长。固定输入单价为 3 美元，把输出单价调到 24 美元后，两者的每千次成本排序会反转。[运行四条 SQL 验证](docs/教学.md)

### 在页面复核这次比较

在「成本推演」中保留代码补全和对话两个项目，切换 12 与 24 美元。两组每千次成本相等时，输出单价约为每百万 Token 14.62 美元。阈值由两组每次平均输入量之差乘以 3，再除以反向的平均输出量之差得到。改变时间范围后重新计算。

![替代价格与成本交点](docs/comparison.png)

想查某一分钟的账？点开费用突增的 18:31，明细页会锁定这一分钟。公开样本中有 859 次请求，示例费率估算为 5.748696 美元。点击「返回原筛选范围」恢复之前的筛选。

## 运行

环境为 Python 3.13、Node.js 24。进入仓库的 tokenlens 目录，在独立虚拟环境执行。首次运行需要联网安装依赖和下载两份 CSV。

```sh
python -m venv .venv
# Windows PowerShell
.\.venv\Scripts\Activate.ps1
# macOS / Linux 使用 source .venv/bin/activate
python -m pip install -r requirements.txt
npm ci
npm run build
python ledger.py azure sim
python -m uvicorn app:app --host 127.0.0.1 --port 8731
```

打开 [本机应用](http://127.0.0.1:8731) 或 [接口文档](http://127.0.0.1:8731/docs)。默认写入 SQLite 文件 lens.db。只要公开数据，可省略 sim。重新导入会检查已有行数，相同数量则跳过，不会覆盖现有数据。要验证完整性请使用新的空库。源文件 SHA-256 校验通过后才进入导入流程。

**MySQL 8.4**　预先创建空库与仅有该库权限的用户，在导入、启动和压测前将环境变量 DATABASE_URL 设为 `mysql+pymysql://USER:PASSWORD@127.0.0.1:3306/tokenlens?charset=utf8mb4`，特殊字符需 URL 编码。迁移步骤记录在 schema_revisions。不要将连接串提交到仓库。

**可选容器**　在环境变量 LENS_PASSWORD 中设置随机字母数字密码，执行 `docker compose up --build`。MySQL 数据保存在命名卷中。容器方案未在本机实跑。应用只面向本机单用户，无登录和租户隔离，请勿暴露到公网。

## 如何使用

- 在总览切换数据集、项目、模型和时间，范围含起点、不含终点。项目栏按费用显示前五项，点击进入明细。分钟图只展示有记录的分钟。
- 明细支持编号检索、列排序、翻页和导出当前筛选范围。CSV 金额单位为百万分之一美元。请求编号包含来源前缀，源文件内按数据行号定位。
- 成本推演按比例应用另一套费率，预算按数据源与项目保存在浏览器，按当前筛选金额判断 80% 和 100% 阈值。阶梯折扣及人民币换算使用独立的自定义场景，不使用实时汇率。没有进行模型质量对照，费用差不能直接证明模型可以替换。
- 计价使用整数微美元，按请求日期选价格版本。标准价在 2024 年调整为 2 / 1 / 10，替代价为 1 / 0 / 4，顺序为未缓存输入、缓存输入、输出。未知缓存视为零。对所有有 Token 用量的事件估价，不推断厂商的失败退款政策。
- 对费用、请求数、失败次数和输入量，用前 12 个活跃分钟的中位数与 MAD 检测向上突增。缺失分钟不补零。相同请求 ID 重复导入会触发事务回滚。无请求正文，不能识别含义相同、编号不同的重复提问。

![成本情景](docs/scenario.png)

[移动端实机页面](docs/390.png)

## 本机事件

浏览器中打开「数据来源」，下载模板后选择本地 CSV，检查请求数、项目数和输入输出合计，确认后才写入。预览和确认都在本机服务校验。单文件不超过 2 MB，重复编号会使整批导入失败。上传前请移除正文与凭据。命令行也可导入。

保存以下内容到未纳入版本控制的 usage.csv，启动服务后运行 `python sdk.py usage.csv`。每批 1 至 5,000 行。切换到本机导入，每 15 秒刷新。时间使用无时区的 UTC 值，耗时为毫秒，ok 取 0 或 1。缓存、延迟和状态可以留空。

```csv
uid,project,model,ts,tin,tout,cached,latency,ok
demo001,Search,example,2025-02-01 08:30:00,900,60,300,420,1
```

在 Python 中调用 `sdk.capture(response, "Search", latency_ms=420)`，response 为已有的 OpenAI 兼容最终响应字典，需包含 id、model、created 和 usage。只提取这些元数据，不传输 choices、提示词或 API 密钥。失败或流式请求可自行整理后调用 sdk.send。切勿导入敏感标识符。导出文件用于核对，字段与导入模板不同。

## 测试与性能

公开样本的每分钟汇总由数据库先按项目与分钟分组，再由 Python 计价。费率按日期生效，每个分钟内单价一致。保留其他数据集的逐条处理，以便统计缓存、状态与延迟分位数。运行 `python summary_bench.py` 对比两条路径，脚本会逐轮核对完整返回内容。MySQL 本机全量公开样本预热后交替执行 10 轮，原逐条处理的中位数 422.53 ms，分组后 69.02 ms。测量范围从查询到汇总完成，不含 HTTP 与页面渲染。

另用 `python tests/features.py` 验证价格切换、突增跳转、恢复筛选和手机端导入。需要先用 SQLite 准备公开样本 lens.db，测试只写临时副本。

```sh
python -m pytest -q
python -m playwright install chromium
# 另开终端，保持已导入 azure 和 sim 的服务运行
python tests/browser.py
# MySQL 已导入两个数据集时
python bench.py
```

浏览器测试验证四种宽度、筛选、翻页、CSV、预算和情景切换，并更新 docs 截图。CI 示例保存在 [工作流模板](docs/tokenlens-ci.yml.example)，未在仓库启用。

本机 MySQL 8.4.13 的 events 表包含 28,185 条公开样本和独立生成的 100,000 条模拟记录。固定模拟项目 Studio 和五分钟窗口，查询 100 条记录。两种计划各预热 1 次、顺序测量 20 次，全表扫描与复合索引范围扫描中位数分别为 **23.447 ms 和 0.381 ms**。输入、输出合计均为 259,622 和 33,878。结果取决于缓存与硬件，只代表该 SQL，本机和模拟数据集仍在 Python 中逐行聚合。导出和分位数计算占用内存，适合本地样本规模。

单独在 1,440 个模拟时间桶注入 48 次突增，命中 41 次，漏报 7 次，误报 0 次，精确率 100%，召回率 85.42%。随机种子 42，未在真实事件标签上验证。[执行计划及测量记录](docs/bench.json)

## 数据来源与署名

[Microsoft Azure LLM Inference Trace 2023](https://github.com/Azure/AzurePublicDataset/blob/77ed9f007086c68a9780a2091a1259523fef508d/AzureLLMInferenceDataset2023.md) 按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用。原文件为 [Code](https://github.com/Azure/AzurePublicDataset/blob/77ed9f007086c68a9780a2091a1259523fef508d/data/AzureLLMInferenceTrace_code.csv) 和 [Conversation](https://github.com/Azure/AzurePublicDataset/blob/77ed9f007086c68a9780a2091a1259523fef508d/data/AzureLLMInferenceTrace_conv.csv)。[导入器](ledger.py) 锁定提交与两个文件的 SHA-256。仅保留 TIMESTAMP、ContextTokens、GeneratedTokens，按文件名添加项目和行号，按分钟汇总并计算假设费用。仓库不附原始 CSV。

上游描述为 2023-11-11 采集，CSV 时间范围为 2023-11-16 18:15:46.6805900 至 19:14:19.9280160，沿用文件时间，时区未知。未披露具体模型、状态、延迟及缓存命中，界面显示缺失值。模拟数据由独立种子 2026 生成。真实样本、模拟请求和本机接入数据互相隔离。

Pratyush Patel, Esha Choukse, Chaojie Zhang, Aashaka Shah, Íñigo Goiri, Saeed Maleki, Ricardo Bianchini. [Splitwise: Efficient generative LLM inference using phase splitting](https://www.microsoft.com/en-us/research/publication/splitwise-efficient-generative-llm-inference-using-phase-splitting/), ISCA 2024.
