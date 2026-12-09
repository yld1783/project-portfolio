import {clock, depot, edges, END_MINUTE, nodes, orderState, roads, runScenario, scenarios, strategies} from "./engine.mjs";
import {startMap, svgNode} from "./dispatch-map.mjs";

const $ = id => document.getElementById(id);
const requested = new URLSearchParams(location.search).get("role");
const roles = {dispatch: "调度台", merchant: "商户", rider: "骑手", customer: "客户", lab: "策略实验"};
const role = Object.hasOwn(roles, requested) ? requested : "dispatch";
const trafficNames = {normal: "通畅", slow: "缓行", heavy: "拥堵"};
const stages = {prep: "备餐中", ready: "待取餐", transit: "配送中", delivered: "已送达"};
const time = minute => String(Math.floor(minute / 60)).padStart(2, "0") + ":" + String(minute % 60).padStart(2, "0");

document.querySelector('[data-page="' + role + '"]').setAttribute("aria-current", "page");

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function actionButton(label, action, value, primary = false) {
  const button = element("button", label, primary ? "primary" : "");
  button.type = "button";
  button.dataset.action = action;
  button.addEventListener("click", () => sendAction(action, typeof value === "function" ? value() : value));
  return button;
}

function control(id, label, options, active) {
  const select = element("select");
  select.id = id;
  select.setAttribute("aria-label", label);
  for (const [key, value] of Object.entries(options)) select.append(new Option(value, key, false, key === active));
  return select;
}

let order = null;
let pending = false;
let mapState;
let reschedule;

function drawLive(data, force = false) {
  if (!force && order?.state.generation === data.state.generation && order?.state.v === data.state.v) return;
  order = data;
  const {state, estimate, events} = data;
  $("live").dataset.generation = state.generation;
  $("order-id").textContent = state.id;
  $("status").textContent = stages[state.stage];
  $("time").textContent = time(state.now);
  $("promise").textContent = time(state.promised);
  const eta = state.stage === "delivered" ? time(state.delivered_at) : time(estimate.lo) + " – " + time(estimate.hi);
  if ($("eta").textContent !== eta) {
    $("eta").textContent = eta;
    $("eta").classList.remove("pulse");
    void $("eta").offsetWidth;
    $("eta").classList.add("pulse");
  }
  $("eta-state").textContent = state.stage === "delivered" ? "实际送达时间" : "根据备餐、路况和骑手上报动态更新";
  const risk = $("risk");
  risk.textContent = state.stage === "delivered" ? (estimate.risk ? "晚于原承诺" : "按时送达")
    : estimate.lo > state.promised ? "预计超出承诺 " + (estimate.lo-state.promised) + "–" + (estimate.hi-state.promised) + " 分钟"
    : estimate.risk ? "预计最多超出 " + (estimate.hi-state.promised) + " 分钟" : "预测在承诺范围内";
  risk.className = estimate.risk ? "warning" : "";

  const steps = [
    [state.stage === "prep" ? "预计出餐" : "商户出餐", state.ready_at ?? state.prep_until, state.ready_at !== null],
    ["骑手到店", state.store_at, state.store_at !== null],
    ["骑手取货", state.pickup_at, state.pickup_at !== null],
    ["客户收货", state.delivered_at, state.delivered_at !== null],
  ];
  const ordered = steps.slice(0,2).sort((a,b) => (a[1] ?? Infinity) - (b[1] ?? Infinity)).concat(steps.slice(2));
  $("steps").replaceChildren(...ordered.map(([label, when, done]) => {
    const row = element("li", "", done ? "done" : "");
    row.append(element("span",label), element("time",when === null ? "—" : time(when)));
    return row;
  }));

  const meanings = [
    ["预计备餐余时", state.stage === "delivered" ? "—" : estimate.wait + " 分钟"],
    ["到店至取餐",state.store_at === null ? "—" : ( (state.pickup_at ?? state.now)-state.store_at ) + " 分钟"],
    ["剩余路程估时", state.stage === "delivered" ? "—" : estimate.road + " 分钟"],
    ["模拟路况", trafficNames[state.traffic]],
    ["异常预留", "+" + estimate.incident + " 分钟"],
  ];
  $("signals").replaceChildren(...meanings.map(([label,value]) => {
    const row = element("div");
    row.append(element("dt",label),element("dd",value));
    return row;
  }));

  const decision = $("decision");
  decision.classList.toggle("warn", estimate.risk);
  if (estimate.risk) {
    decision.textContent = state.stage === "delivered" ? "实际晚于初始承诺。可根据时间线复核出餐、取餐及异常记录。"
      : state.stage === "prep" ? "预计超过原承诺上限。先核对商户备餐时间。"
      : "预计可能晚于承诺。保留路况和骑手申报，交由人工复核。";
  } else {
    decision.textContent = state.stage === "delivered" ? "已按时送达，履约记录保留。"
      : "当前预测在承诺范围内。有新事件时自动更新预计送达区间。";
  }
  const {training, holdout, mae, baseline} = data.model;
  $("model-info").textContent = "用 " + training + " 条模拟车程拟合路况系数，在 " + holdout + " 条留出样例验证。平均绝对误差 " +
    mae + " 分钟，固定车程基线 " + baseline + " 分钟。当前演示无实时交通馈送。";

  $("event-count").textContent = events.length + " 条更新";
  $("events").replaceChildren(...(events.length ? events : [{time: state.now, role:"dispatch", text:"订单已接收，商户开始备餐"}]).map(entry => {
    const li = element("li");
    li.append(element("time",time(entry.time)), element("span",roles[entry.role],"event-role"), element("span",entry.text));
    return li;
  }));
  if (mapState) mapState({...state, road: estimate.road});
  drawActions(state);
}

function drawActions(state) {
  const target = $("actions");
  const grid = element("div", "", "action-grid");
  const add = (...nodes) => grid.append(...nodes);
  const previous = target.querySelector("select")?.value;
  if (role === "merchant" && state.stage === "prep") {
    const prep = control("prep-duration", "还需备餐时间", {5:"5 分钟", 10:"10 分钟", 15:"15 分钟", 20:"20 分钟"}, previous ?? "10");
    add(prep, actionButton("更新出餐预估","estimate", () => Number(prep.value)), actionButton("确认出餐","ready",null,true));
  } else if (role === "merchant") {
    add(element("p","已提交出餐时间。可在三端消息中查看后续履约动态。"));
  } else if (role === "rider" && state.stage !== "delivered") {
    if (state.store_at === null) add(actionButton("我已到店","arrive",null,true));
    else if (state.stage === "ready") add(actionButton("确认取餐","pickup",null,true));
    else if (state.stage === "prep") add(element("p","等餐中。商户确认出餐后可以取餐。"));
    else if (state.stage === "transit") {
      if (state.incident) add(actionButton("解除异常","clear_incident",null));
      else {
        const issue = control("incident-type","骑手突发状况", {road:"道路受阻",vehicle:"车辆故障",weather:"天气影响"}, previous ?? "road");
        add(issue, actionButton("上报异常","report",() => issue.value));
      }
      add(actionButton("确认送达","deliver",null,true));
    }
  } else if (role === "dispatch") {
    if (state.stage !== "delivered") {
      const fallback = state.traffic === "heavy" ? "normal" : "heavy";
      const select = control("traffic-type","模拟路况选项",trafficNames, previous ?? fallback);
      add(select, actionButton("更新模拟路况","traffic",() => select.value,true),actionButton("前进 5 分钟","advance",null));
    }
    add(actionButton("重开演示","reset",null));
  } else {
    add(element("p",state.stage === "delivered" ? "订单已送达，所有状态更新仍可回看。" : "关注预计送达区间和最新配送进度。"));
  }
  target.replaceChildren(grid);
}

function connection(online) {
  $("connection").textContent = online ? "三端同步中" : "同步中断，正在重试";
  $("connection").parentElement.classList.toggle("offline", !online);
}

async function refreshOrder() {
  if (pending) return;
  try {
    const response = await fetch("./api/order", {cache:"no-store"});
    if (!response.ok) throw new Error("连接失败");
    const snapshot = await response.json();
    if (!pending && (!order || snapshot.state.generation > order.state.generation ||
        snapshot.state.generation === order.state.generation && snapshot.state.v >= order.state.v)) drawLive(snapshot);
    connection(true);
  } catch {
    connection(false);
  }
}

async function sendAction(action, value) {
  if (!order || pending) return;
  pending = true;
  const {generation, v} = order.state;
  $("feedback").textContent = "提交中…";
  for (const button of $("actions").querySelectorAll("button")) button.disabled = true;
  try {
    const response = await fetch("./api/order", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({role,action,value,generation,version:v,request_id:crypto.randomUUID()}),
    });
    const snapshot = await response.json();
    if (!response.ok) throw new Error(snapshot.error);
    $("feedback").textContent = "操作已同步";
    drawLive(snapshot);
  } catch (error) {
    $("feedback").textContent = error.message || "同步失败，请重试。";
  } finally {
    pending = false;
    for (const button of $("actions").querySelectorAll("button")) button.disabled = false;
    refreshOrder();
  }
}

function initLive() {
  const titles = {
    dispatch:["配送调度","看出餐、取货、途中异常如何影响预计送达。"],
    merchant:["商户工作台","同步备餐进度，减少骑手到店后的等待。"],
    rider:["配送员工作台","取餐、上报突发状况，并查看送达时间变化。"],
    customer:["订单配送进度","查看出餐、取餐和预计送达时间。"],
  };
  $("title").textContent = titles[role][0];
  $("subtitle").textContent = titles[role][1];
  $("actions-title").textContent = role === "customer" ? "配送说明" : "订单操作";
  $("live").hidden = false;
  startMap($("shanghai-map"), $("map-caption"), $("zoom-in"), $("zoom-out"), $("map-reset")).then(update => {
    mapState = update;
    if (order) mapState({...order.state, road:order.estimate.road});
  }).catch(() => { $("shanghai-map").textContent = "街道地图未能加载，请检查本地数据文件。"; });
  refreshOrder();
  reschedule = window.setInterval(refreshOrder, 850);
  window.addEventListener("pagehide", () => clearInterval(reschedule), {once:true});
}

function initLab() {
  $("lab").hidden = false;
  $("connection").textContent = "本机策略仿真";
  let scene = scenarios[0];
  let strategy = "nearest";
  let closure = null;
  let minute = 0;
  let selected = null;
  let runs;
  let play = null;
  const stateNames = {done:"按时签收",late:"超时签收",risk:"预测超时",active:"配送中",waiting:"待分配"};
  const sceneSelect = $("scene"), strategySelect = $("strategy"), closureSelect = $("closure-road");
  for (const item of scenarios) sceneSelect.append(new Option(item.label,item.id));
  for (const [id,item] of Object.entries(strategies)) strategySelect.append(new Option(item.label,id));
  for (const road of roads) closureSelect.append(new Option(road.label,road.id));
  const svg = svgNode("svg",{viewBox:"0 0 800 499",role:"img","aria-label":"模拟道路和车辆位置"});
  svg.append(svgNode("rect",{width:800,height:499,fill:"#142d32"}));
  const blocks = svgNode("g",{fill:"#1a393b"});
  for (let r=0;r<5;r++) for (let c=0;c<7;c++) {
    const a=nodes[r*8+c], b=nodes[(r+1)*8+c+1];
    blocks.append(svgNode("rect",{x:a.x+8,y:a.y+8,width:b.x-a.x-16,height:b.y-a.y-16,rx:5}));
  }
  svg.append(blocks);
  for (const edge of edges) svg.append(lineSvg(edge.a,edge.b,"#5d777a",4));
  const base = nodes[depot];
  svg.append(svgNode("circle",{cx:base.x,cy:base.y,r:12,fill:"#15242e",stroke:"#e9f6f2","stroke-width":2}));
  svg.append(svgNode("text",{x:base.x+16,y:base.y+24,fill:"#effaf8","font-size":14},"配送站"));
  const paths = svgNode("g");
  const orderLayer = svgNode("g");
  const cars = svgNode("g");
  svg.append(paths,orderLayer,cars);
  $("lab-map").append(svg);

  function lineSvg(first,last,stroke,width, dash) {
    const a=nodes[first], b=nodes[last];
    const attrs = {x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke,"stroke-width":width,"stroke-linecap":"round"};
    if (dash) attrs["stroke-dasharray"] = dash;
    return svgNode("line",attrs);
  }

  function listOrders() {
    $("lab-list").replaceChildren(...runs[strategy].orders.map(order => {
      const button = element("button");
      button.type = "button";
      button.dataset.order = order.id;
      button.addEventListener("click", () => {
        selected = selected === order.id ? null : order.id;
        render();
      });
      button.append(element("span","#"+order.id+" "+order.label),element("b"));
      return button;
    }));
  }

  function render() {
    const run = runs[strategy];
    const frame = run.frames[minute];
    $("minute").value = minute;
    $("lab-clock").textContent = clock(minute);
    const completed = run.orders.filter(order => order.delivered !== null && order.delivered <= minute).length;
    $("lab-progress").textContent = "已签收 " + completed + " / " + run.orders.length + " · " + frame.km.toFixed(1) + " km";
    $("lab-map-info").textContent = strategies[strategy].label + " · " + clock(minute);
    const notice = $("road-notice");
    notice.textContent = closure ? closure.label + "于 " + clock(closure.minute) + " 封闭。车辆到达下一路口时避开封闭路段。"
      : "拖动时间轴到目标时刻后注入封路事件。";
    notice.classList.toggle("warn", Boolean(frame.blocked));
    $("open-road").disabled = !closure;

    paths.replaceChildren();
    orderLayer.replaceChildren();
    cars.replaceChildren();
    for (const car of frame.vehicles) {
      for (const leg of car.route) paths.append(lineSvg(leg.from,leg.to,car.color,5));
    }
    if (frame.blocked) {
      const road = edges.find(edge => edge.id === frame.blocked);
      paths.append(lineSvg(road.a,road.b,"#ff9f9c",9,"9 8"));
    }
    for (const order of run.orders) {
      const at = nodes[order.node], status = orderState(order,minute);
      const button = $("lab-list").querySelector('[data-order="' + order.id + '"]');
      button.dataset.status = status;
      button.setAttribute("aria-pressed", String(order.id === selected));
      button.querySelector("b").textContent = stateNames[status];
      const paint = status === "risk" || status === "late" ? "#ffce88" : status === "done" ? "#7cecd0" : "#aabcca";
      const dot = svgNode("circle",{cx:at.x,cy:at.y,r:order.id===selected ? 12 : 6,fill:"#173037",stroke:paint,"stroke-width":2.5});
      dot.append(svgNode("title",{}, "#" + order.id + " " + order.label));
      orderLayer.append(dot,svgNode("text",{x:at.x+10,y:at.y-9,fill:"#deeded","font-size":11},order.id));
    }
    for (const car of frame.vehicles) cars.append(svgNode("circle",{cx:car.x,cy:car.y,r:7,fill:car.color,stroke:"#0b1a20","stroke-width":2}));
    const active = run.orders.find(order => order.id === selected);
    $("lab-order-info").textContent = active ? "#" + active.id + " " + active.label + " · 承诺前 " + clock(active.due) +
      " · 模拟送达 " + (active.delivered === null ? "未分配" : clock(active.delivered)) : "点选订单查看承诺时限和模拟送达时间。";
  }

  function comparison() {
    $("lab-comparison").replaceChildren(...Object.entries(runs).map(([key, run]) => {
      const tile = element("div");
      tile.append(element("strong",strategies[key].label),
        element("span",run.summary.late + " 单超时 · " + run.summary.km.toFixed(1) + " km · " + run.summary.unresolved + " 单未完成"));
      return tile;
    }));
    $("lab-events").replaceChildren(...runs[strategy].events.map(event => {
      const button = element("button", clock(event.minute) + " " + event.text);
      button.type = "button";
      button.addEventListener("click", () => { stop(); minute=event.minute; render(); });
      return button;
    }));
  }

  function build() {
    runs = Object.fromEntries(Object.keys(strategies).map(id=>[id,runScenario(scene,id,closure)]));
    listOrders();
    comparison();
    render();
  }

  function stop() {
    clearInterval(play);
    play=null;
    $("play").textContent="播放";
  }

  sceneSelect.addEventListener("change", () => {
    stop();
    scene=scenarios.find(item=>item.id===sceneSelect.value);
    minute=0; closure=null; selected=null; closureSelect.value=roads[scene.road].id;
    build();
  });
  strategySelect.addEventListener("change", () => { strategy=strategySelect.value; listOrders(); comparison(); render(); });
  $("minute").addEventListener("input", () => { stop(); minute=Number($("minute").value); render(); });
  $("close-road").addEventListener("click", () => {
    stop();
    const road=roads.find(item=>item.id===closureSelect.value);
    closure={...road,minute};
    build();
  });
  $("open-road").addEventListener("click", () => { stop(); closure=null; build(); });
  $("play").addEventListener("click", () => {
    if (play) return stop();
    if (minute===END_MINUTE) minute=0;
    $("play").textContent="暂停";
    render();
    play=setInterval(() => { minute++; render(); if (minute===END_MINUTE) stop(); }, 360);
  });
  build();
}

if (role === "lab") initLab();
else initLive();
