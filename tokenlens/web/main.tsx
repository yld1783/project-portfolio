import { Import } from "./Import";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Layers,
  Sun,
  Moon,
  Download,
  ArrowUpRight,
  Database,
  Search,
  RotateCcw,
  ChartNoAxesCombined,
  Table2,
  SlidersHorizontal,
  Activity,
  ArrowRight,
  Clock3,
} from "lucide-react";
import * as ec from "echarts/core";
import { LineChart } from "echarts/charts";
import {
  GridComponent,
  TooltipComponent,
  DataZoomComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import "./style.css";
ec.use([
  LineChart,
  GridComponent,
  TooltipComponent,
  DataZoomComponent,
  CanvasRenderer,
]);
type Summary = {
  tin: number;
  tout: number;
  n: number;
  total: number;
  alt: number;
  known: number;
  cached: number;
  series: [string, number, number, number, number, number][];
  groups: Record<string, number[]>;
  alerts: Record<string, number[]>;
  lat: number[];
  success: number | null;
};
type Log = {
  uid: string;
  project: string;
  model: string;
  ts: string;
  tin: number;
  tout: number;
  latency: number | null;
  cost: number;
  ok: number | null;
};
const blank = { project: "", model: "", start: "", end: "", q: "" };
const name = (s: string) =>
  (
    ({ code: "代码补全", conv: "对话", unknown: "未披露" }) as Record<
      string,
      string
    >
  )[s] || s;
const num = (n: number) => n.toLocaleString("en-US");
const usd = (n: number, p = 2) => "$" + (n / 1e6).toFixed(p);
const compact = (n: number) =>
  n >= 1e6
    ? (n / 1e6).toFixed(2) + "M"
    : n >= 1e3
      ? (n / 1e3).toFixed(1) + "k"
      : String(n);
const tabs = ["用量总览", "请求明细", "成本推演", "数据来源"];
const icons = [ChartNoAxesCombined, Table2, SlidersHorizontal, Database];
async function get(url: string, signal: AbortSignal) {
  const r = await fetch(url, { signal });
  if (!r.ok) throw Error("读取失败");
  return r.json();
}
function Trend({ d, dark }: { d: Summary; dark: boolean }) {
  const node = useRef<HTMLDivElement>(null);
  const [mode, set] = useState(0);
  useEffect(() => {
    const chart = ec.init(node.current!);
    const color = dark ? "#9caeaf" : "#657577";
    const lines =
      mode === 0 ? ["输入", "输出"] : mode === 1 ? ["请求"] : ["估算 USD"];
    chart.setOption({
      color: [dark ? "#42dbb6" : "#008673", "#e99847"],
      animationDuration: 450,
      grid: { left: 53, right: 18, top: 16, bottom: 46 },
      tooltip: { trigger: "axis", renderMode: "richText" },
      xAxis: {
        type: "category",
        boundaryGap: false,
        data: d.series.map((p) => p[0]),
        axisLabel: {
          color,
          formatter: (s: string) => s.slice(11),
          hideOverlap: true,
        },
        axisTick: { show: false },
        axisLine: { show: false },
      },
      yAxis: {
        type: "value",
        splitNumber: 4,
        axisLabel: { color, formatter: compact },
        splitLine: {
          lineStyle: { color: dark ? "#304041" : "#e4ebe9", type: "dashed" },
        },
      },
      dataZoom: [
        {
          type: "slider",
          height: 9,
          bottom: 3,
          borderColor: "transparent",
          showDetail: false,
          brushSelect: false,
          showDataShadow: false,
          fillerColor: "#159b8425",
          handleSize: 12,
        },
      ],
      series: lines.map((n, i) => ({
        name: n,
        type: "line",
        showSymbol: d.series.length < 4,
        smooth: 0.2,
        lineStyle: { width: 2.3 },
        areaStyle: {
          color: new ec.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: i ? "#eda24a50" : "#16b79b50" },
            { offset: 1, color: "#16b79b00" },
          ]),
        },
        data: d.series.map((p) =>
          mode === 0 ? p[i + 1] : mode === 1 ? p[4] : p[3] / 1e6,
        ),
      })),
    });
    const ob = new ResizeObserver(() => chart.resize());
    ob.observe(node.current!);
    return () => {
      ob.disconnect();
      chart.dispose();
    };
  }, [d, mode, dark]);
  return (
    <section className="trend">
      <div className="row">
        <h2>每分钟用量</h2>
        <div className="switch">
          {["Token", "请求", "费用"].map((s, i) => (
            <button
              key={s}
              className={mode === i ? "on" : ""}
              onClick={() => set(i)}
            >
              {s}
            </button>
          ))}
        </div>
      </div>
      <small>
        {mode === 0 ? (
          <>
            <i />
            输入　　 <i className="orange" />
            输出
          </>
        ) : mode === 1 ? (
          "请求次数"
        ) : (
          "估算费用 · USD"
        )}
      </small>
      <div ref={node} className="graph" />
    </section>
  );
}
function Tier({ d }: { d: Summary }) {
  const [threshold, thresholdSet] = useState("10"),
    [discount, discountSet] = useState("15"),
    [fx, fxSet] = useState("7");
  const inputs = [
    ["门槛（百万输入 Token）", threshold, thresholdSet],
    ["超额部分折扣率（%）", discount, discountSet],
    ["示例汇率（人民币 / 美元）", fx, fxSet],
  ] as const;
  const valid =
    inputs.every(([, v]) => v !== "" && Number.isFinite(+v) && +v >= 0) &&
    +discount <= 100 &&
    +fx > 0;
  const saved =
    (Math.max(0, d.tin - d.cached - Number(threshold) * 1e6) *
      2 *
      Number(discount)) /
    100;
  const base = (d.tin - d.cached) * 2 + d.cached + 10 * d.tout;
  return (
    <section className="article">
      <h2>阶梯价与汇率试算</h2>
      <p>
        独立情景。筛选期内统一按 2 / 1 / 10
        美元计价，只有超过门槛的未缓存输入享受折扣。
      </p>
      {inputs.map(([label, v, set]) => (
        <label key={label}>
          {label}
          <input
            style={{ width: 85 }}
            type="number"
            min="0"
            step="any"
            value={v}
            onChange={(e) => set(e.target.value)}
          />
        </label>
      ))}
      {valid ? (
        <p>
          预计减少 {usd(saved)}。折后 {usd(base - saved)}，约合人民币{" "}
          {(((base - saved) * Number(fx)) / 1e6).toFixed(2)} 元。
        </p>
      ) : (
        <p>请检查门槛、折扣及汇率。</p>
      )}
    </section>
  );
}
function Comparison({ groups }: { groups: Summary["groups"] }) {
  const [price, set] = useState("12");
  const entries = Object.entries(groups);
  if (entries.length !== 2) return null;
  const costs = entries
    .map(([k, [tin, tout, , n]]) => ({
      k,
      n,
      x: tin / n,
      y: tout / n,
      c: (tin * 3 + tout * Number(price)) / n / 1000,
    }))
    .sort((a, b) => b.c - a.c);
  const [a, b] = costs;
  const cross = (3 * (a.x - b.x)) / (b.y - a.y);
  return (
    <section className="compare">
      <div className="row">
        <h2>每千次请求，哪个项目更贵？</h2>
        <label>
          输出单价 USD
          <input
            aria-label="输出单价"
            type="number"
            min="0"
            max="10000"
            value={price}
            onChange={(e) => set(e.target.value)}
          />
        </label>
      </div>
      <small>
        固定输入单价为每百万 Token 3
        美元。修改输出单价，观察当前样本的成本排名。
      </small>
      {price !== "" && +price >= 0 && +price <= 10000 ? (
        <>
          {costs.map((o) => (
            <div key={o.k} className="rank">
              <span>{name(o.k)}</span>
              <progress max={a.c || 1} value={o.c} />
              <strong>${o.c.toFixed(3)}</strong>
            </div>
          ))}
          <div className="actions">
            <span>
              {cross > 0 && Number.isFinite(cross)
                ? "两者每千次费用相等时，输出单价约为 $" +
                  cross.toFixed(2) +
                  " / 百万 Token。"
                : "当前用量结构下没有正的交点。"}
            </span>
            {[12, 24].map((x) => (
              <button key={x} onClick={() => set(String(x))}>
                试算 ${x}
              </button>
            ))}
          </div>
        </>
      ) : (
        <p>单价应介于 0 和 10,000 之间。</p>
      )}
    </section>
  );
}
function App() {
  const [receipt, received] = useState(0);
  const [previous, remember] = useState<typeof blank>();
  function inspect(ts: string) {
    const start = ts.replace(" ", "T");
    const end = new Date(Date.parse(start + ":00Z") + 60000)
      .toISOString()
      .slice(0, 16);
    remember(f);
    update({ start, end });
    go(1);
  }

  const [source, sourceSet] = useState("azure"),
    [f, filter] = useState(blank),
    [tab, go] = useState(0),
    [dark, theme] = useState(localStorage.theme === "dark");
  const [opts, options] = useState({
      project: [] as string[],
      model: [] as string[],
    }),
    [d, data] = useState<Summary>(),
    [logs, rows] = useState<Log[]>([]),
    [err, error] = useState(""),
    [page, paginate] = useState(1),
    [order, sort] = useState("ts"),
    [asc, reverse] = useState(false);
  const [ratio, change] = useState(50),
    [tick, refresh] = useState(0);
  useEffect(() => {
    if (source !== "local") return;
    const id = window.setInterval(() => {
      if (!document.hidden) refresh((v) => v + 1);
    }, 15000);
    return () => window.clearInterval(id);
  }, [source]);
  const key = "budget:" + source + ":" + f.project;
  const [limit, budget] = useState(localStorage[key] ?? "200");
  const params = new URLSearchParams({ source, ...f }).toString();
  const query = "/api/logs?" + params + "&order=" + order + "&asc=" + asc;
  function update(x: Partial<typeof blank>) {
    filter({ ...f, ...x });
    paginate(1);
  }
  useEffect(() => budget(localStorage[key] ?? "200"), [key]);
  useEffect(() => {
    const ctl = new AbortController();
    get("/api/options?source=" + source, ctl.signal)
      .then(options)
      .catch(() => {});
    return () => ctl.abort();
  }, [source, tick]);
  useEffect(() => {
    const c = new AbortController();
    error("");
    data(undefined);
    const t = setTimeout(
      () =>
        get("/api/summary?" + params, c.signal)
          .then(data)
          .catch(() => {
            if (!c.signal.aborted) error("无法读取数据，请检查数据库连接。");
          }),
      120,
    );
    return () => {
      clearTimeout(t);
      c.abort();
    };
  }, [params, tick]);
  useEffect(() => {
    const c = new AbortController();
    rows([]);
    if (tab === 1)
      get(query + "&page=" + page, c.signal)
        .then(rows)
        .catch(() => {
          if (!c.signal.aborted) error("请求明细加载失败");
        });
    return () => c.abort();
  }, [query, page, tab, tick]);
  const alerts = d
    ? Object.entries(d.alerts).flatMap(([k, v]) =>
        v.map((i) => ({ k, ts: d.series[i][0], point: d.series[i] })),
      )
    : [];
  const share = d && Number(limit) > 0 ? d.total / 1e4 / Number(limit) : 0;
  return (
    <div className={dark ? "dark shell" : "shell"}>
      <header>
        <div className="bar">
          <strong>
            <Layers size={26} strokeWidth={2.6} />
            TokenLens
          </strong>
          <nav>
            {tabs.map((x, i) => {
              const Icon = icons[i];
              return (
                <button
                  key={x}
                  className={i === tab ? "active" : ""}
                  onClick={() => go(i)}
                >
                  <Icon size={16} />
                  {x}
                </button>
              );
            })}
          </nav>
          <button
            aria-label="切换主题"
            onClick={() => {
              theme(!dark);
              localStorage.theme = dark ? "light" : "dark";
            }}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
        </div>
      </header>
      <main>
        <div className="row intro">
          <div>
            <small className="eyebrow">INFERENCE ANALYTICS　 /　 USD</small>
            <h1>{tabs[tab]}</h1>
          </div>
          <div className="actions">
            <select
              aria-label="数据集"
              value={source}
              onChange={(e) => {
                remember(undefined);
                received(0);
                sourceSet(e.target.value);
                update(blank);
              }}
            >
              <option value="azure">Azure 2023 · 公开样本</option>
              <option value="sim">模拟压测 · 10 万条</option>
              <option value="local">本机导入 · 15 秒刷新</option>
            </select>
            <a className="download" href={query + "&export=true"}>
              <Download size={16} />
              导出 CSV
            </a>
          </div>
        </div>
        {tab !== 3 && (
          <div className="filters">
            {(["project", "model"] as const).map((k) => (
              <select
                aria-label={k}
                key={k}
                value={f[k]}
                onChange={(e) => update({ [k]: e.target.value })}
              >
                <option value="">
                  {k === "model" ? "全部模型" : "全部项目"}
                </option>
                {opts[k].map((s) => (
                  <option key={s} value={s}>
                    {source === "azure" ? name(s) : s}
                  </option>
                ))}
              </select>
            ))}
            <label>
              从
              <input
                aria-label="起始时间"
                type="datetime-local"
                value={f.start}
                onChange={(e) => update({ start: e.target.value })}
              />
            </label>
            <label>
              至
              <input
                aria-label="结束时间"
                type="datetime-local"
                value={f.end}
                onChange={(e) => update({ end: e.target.value })}
              />
            </label>
            <button
              title="重置筛选"
              onClick={() => {
                remember(undefined);
                update(blank);
                refresh(tick + 1);
              }}
            >
              <RotateCcw size={16} />
              重置
            </button>
          </div>
        )}
        {f.q && tab !== 1 && tab !== 3 && (
          <button onClick={() => update({ q: "" })}>编号包含 {f.q}　×</button>
        )}
        {tab === 1 && (
          <label className="search">
            <Search size={16} />
            <input
              placeholder="搜索请求编号"
              value={f.q}
              onChange={(e) => update({ q: e.target.value })}
            />
          </label>
        )}
        {receipt > 0 && source === "local" && (
          <button onClick={() => received(0)}>
            已导入 {receipt} 条本机请求　×
          </button>
        )}
        {previous && tab === 1 && (
          <button
            className="link"
            onClick={() => {
              update(previous);
              remember(undefined);
              go(2);
            }}
          >
            ← 返回原筛选范围
          </button>
        )}
        {tab === 3 ? (
          <>
            <Import
              done={(n) => {
                received(n);
                remember(undefined);
                sourceSet("local");
                update(blank);
                refresh((t) => t + 1);
                go(1);
              }}
            />
            <section className="article">
              <h2>Azure LLM Inference Trace 2023</h2>
              <p>
                代码补全 8,819 条，对话 19,366
                条。原始文件只记录时间、输入与生成 Token
                数。项目按文件名分组，模型、响应耗时、成功率和缓存命中未披露。金额按示例费率估算，未知缓存按零处理。
              </p>
              <p>
                上游说明的采集日期为 11 月 11 日，文件时间戳为 2023 年 11 月 16
                日 18:15 至 19:14。这里保留原时间，不推断时区。
              </p>
              <a href="https://github.com/Azure/AzurePublicDataset/blob/77ed9f007086c68a9780a2091a1259523fef508d/AzureLLMInferenceDataset2023.md">
                Microsoft Azure · Splitwise, ISCA 2024 · CC BY 4.0{" "}
                <ArrowUpRight size={16} />
              </a>
              <h2>其他数据集</h2>
              <p>
                模拟压测由固定随机种子生成，不能用来评价厂商。选择本机导入后可查看
                SDK 或 CSV 写入的数据。只导入请求元数据，不上传消息正文。
              </p>
              <code>python sdk.py usage.csv</code>
              <p>
                时间范围含起点、不含终点。图表按有请求的分钟聚合，拖动下方滑块缩放。数据保存在本地，预算设置保存在当前浏览器中。
              </p>
            </section>
          </>
        ) : err ? (
          <section>{err}</section>
        ) : !d ? (
          <section className="loading">正在汇总用量…</section>
        ) : !d.n ? (
          <section>
            暂无匹配请求。请重置筛选或在数据来源中查看导入方式。
          </section>
        ) : (
          <>
            <div className="notice">
              <Clock3 size={14} />
              {d.series[0][0]} – {d.series.at(-1)?.[0].slice(5)}　·　
              {source === "azure"
                ? "公开用量，示例费率估算"
                : source === "sim"
                  ? "模拟请求与费率"
                  : "本机用量，示例费率估算"}
            </div>
            {tab === 0 && (
              <>
                <section className="metrics">
                  {[
                    ["请求总数", num(d.n), d.series.length + " 个活跃分钟"],
                    ["输入 Token", compact(d.tin), num(d.tin)],
                    ["输出 Token", compact(d.tout), num(d.tout)],
                    [
                      "估算费用",
                      usd(d.total),
                      "每千次 " + usd((d.total * 1000) / d.n),
                    ],
                  ].map(([k, v, s]) => (
                    <div key={k}>
                      <small>{k}</small>
                      <b>{v}</b>
                      <small>{s}</small>
                    </div>
                  ))}
                </section>
                <div className="grid">
                  <Trend d={d} dark={dark} />
                  <section className="mix">
                    <h2>费用分布</h2>
                    <small>按项目分组 · 估算 USD</small>
                    {Object.entries(d.groups)
                      .sort((a, b) => b[1][2] - a[1][2])
                      .slice(0, 5)
                      .map(([k, x]) => (
                        <button
                          key={k}
                          onClick={() => {
                            update({ project: k });
                            go(1);
                          }}
                        >
                          <div className="row">
                            <span>{source === "azure" ? name(k) : k} ↗</span>
                            <strong>{usd(x[2])}</strong>
                          </div>
                          <progress max={d.total || 1} value={x[2]} />
                          <small>
                            {num(x[3])} 次　
                            {((100 * x[2]) / (d.total || 1)).toFixed(1)}%
                          </small>
                        </button>
                      ))}
                    <button className="link" onClick={() => go(2)}>
                      比较替代费率 <ArrowRight size={16} />
                    </button>
                  </section>
                </div>
                <section className="stats">
                  <span>
                    成功率　{d.success === null ? "未提供" : d.success + "%"}
                  </span>
                  <span>
                    延迟 P50 / P95 / P99　
                    {d.lat.length ? d.lat.join(" / ") + " ms" : "未提供"}
                  </span>
                  <span>缓存 Token　{d.known ? num(d.cached) : "未提供"}</span>
                  <button onClick={() => go(2)}>
                    <Activity size={16} />
                    突增 {alerts.length}
                  </button>
                </section>
              </>
            )}
            {tab === 1 && (
              <section>
                <div className="row">
                  <h2>{num(d.n)} 条请求</h2>
                  <button
                    onClick={() => {
                      reverse(!asc);
                      paginate(1);
                    }}
                  >
                    {asc ? "升序 ↑" : "降序 ↓"}
                  </button>
                </div>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "编号",
                          "时间",
                          "项目",
                          "模型",
                          "输入",
                          "输出",
                          "延迟 ms",
                          "状态",
                          "估算 USD",
                        ].map((s, i) => {
                          const k = [
                            "",
                            "ts",
                            "",
                            "",
                            "tin",
                            "tout",
                            "latency",
                          ][i];
                          return (
                            <th key={s}>
                              {k ? (
                                <button
                                  onClick={() => {
                                    sort(k);
                                    paginate(1);
                                  }}
                                >
                                  {s}
                                  {order === k ? " •" : ""}
                                </button>
                              ) : (
                                s
                              )}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {logs.map((r) => (
                        <tr key={r.uid}>
                          {[
                            r.uid,
                            r.ts.slice(0, 19),
                            source === "azure" ? name(r.project) : r.project,
                            source === "azure" ? name(r.model) : r.model,
                            r.tin,
                            r.tout,
                            r.latency ?? "—",
                            r.ok === null ? "—" : r.ok ? "成功" : "失败",
                            usd(r.cost, 6),
                          ].map((v, i) => (
                            <td key={i}>{v}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="row">
                  <button
                    disabled={page <= 1}
                    onClick={() => paginate(page - 1)}
                  >
                    上一页
                  </button>
                  {page} / {Math.ceil(d.n / 15)}
                  <button
                    disabled={page * 15 >= d.n}
                    onClick={() => paginate(page + 1)}
                  >
                    下一页
                  </button>
                </div>
              </section>
            )}
            {tab === 2 && (
              <div className="grid">
                <section className="article">
                  <h2>替代费率推演</h2>
                  <p>
                    按相同比例迁移各类 Token，保持用量不变。替代比例 {ratio}%
                  </p>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={ratio}
                    onChange={(e) => change(+e.target.value)}
                  />
                  <b>{usd(d.total - ((d.total - d.alt) * ratio) / 100)}</b>
                  <p>
                    原估算 {usd(d.total)}　预计减少{" "}
                    {usd(((d.total - d.alt) * ratio) / 100)}
                  </p>
                  <p>
                    每百万 Token 按未缓存输入 / 缓存输入 / 输出计价。标准方案
                    2024 年以前为 3 / 1 / 12 美元，此后为 2 / 1 / 10
                    美元。替代方案为 1 / 0 / 4 美元。未知缓存按 0
                    计。模型质量尚未验证。
                  </p>
                </section>
                <section>
                  <h2>筛选范围预算</h2>
                  <label>
                    USD{" "}
                    <input
                      type="number"
                      min="0.01"
                      step=".01"
                      value={limit}
                      onChange={(e) => {
                        budget(e.target.value);
                        localStorage[key] = e.target.value;
                      }}
                    />
                  </label>
                  <progress max="100" value={Math.min(100, share)} />
                  <p>
                    {Number(limit) > 0
                      ? share.toFixed(1) +
                        "% · " +
                        (share >= 100
                          ? "已达上限"
                          : share >= 80
                            ? "接近上限"
                            : "额度充足")
                      : "请输入正数"}
                  </p>
                  <small>按数据集和项目保存，用当前筛选结果比较。</small>
                </section>
                <section>
                  <h2>突增提示 · {alerts.length}</h2>
                  <p>
                    与前 12 个活跃分钟的中位数比较，增幅超过 50%
                    且超过四倍稳健标准差。
                  </p>
                  {!alerts.length && <p>当前筛选范围内未发现突增。</p>}
                  {alerts.map(({ k, ts, point }) => (
                    <button
                      className="spike"
                      key={k + ts}
                      onClick={() => inspect(ts)}
                    >
                      <span>
                        {ts}　{k}
                      </span>
                      <strong>
                        {k === "费用"
                          ? usd(point[3])
                          : num(
                              point[
                                k === "输入量" ? 1 : k === "请求量" ? 4 : 5
                              ],
                            )}{" "}
                        ↗
                      </strong>
                    </button>
                  ))}
                </section>
                <Tier d={d} />
                {source === "azure" && <Comparison groups={d.groups} />}
              </div>
            )}
          </>
        )}
        <footer>
          TokenLens　/　
          {source === "azure"
            ? "Microsoft Azure · Splitwise · CC BY 4.0"
            : source === "sim"
              ? "合成数据"
              : "本机导入"}
          　·　仅作费用估算
        </footer>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
