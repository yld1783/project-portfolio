const SVG = "http://www.w3.org/2000/svg";
const inks = {
  main: ["#547479", 2.4], street: ["#456267", 1.7],
  local: ["#385657", 1.05], trail: ["#304848", .75],
};

export function svgNode(name, attrs = {}, label = "") {
  const el = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  if (label) el.textContent = label;
  return el;
}

function points(path) {
  return path.map(p => p.join(",")).join(" ");
}

export async function startMap(container, caption, zoomIn, zoomOut, reset) {
  const response = await fetch("./shanghai-streets.json");
  if (!response.ok) throw new Error("上海街道数据读取失败");
  const data = await response.json();
  const map = svgNode("svg", {role: "img", "aria-label": "上海杨浦实景街道及示例路线", tabindex: 0});
  map.style.touchAction = "pan-y";
  map.append(svgNode("rect", {width: data.width, height: data.height, fill: "#142d32"}));
  const layers = Object.fromEntries(Object.keys(inks).map(kind => [kind, svgNode("g")]));
  for (const [kind, coordinates] of data.roads) {
    const [stroke, width] = inks[kind];
    layers[kind].append(svgNode("polyline", {points: points(coordinates), fill: "none", stroke,
      "stroke-width": width, "stroke-linejoin": "round"}));
  }
  for (const kind of ["trail", "local", "street", "main"]) map.append(layers[kind]);
  const labels = svgNode("g", {fill: "#c2d6d7", "font-size": 11, "font-family": "sans-serif",
    stroke: "#142d32", "stroke-width": 4, "paint-order": "stroke"});
  for (const [label, x, y] of data.labels) labels.append(svgNode("text", {x, y}, label));
  map.append(labels);
  const [startX, startY] = data.trip[0];
  const [endX, endY] = data.trip.at(-1);
  map.append(svgNode("polyline", {points: points(data.trip), fill: "none", stroke: "#0e252d",
    "stroke-width": 11, "stroke-linecap": "round", "stroke-linejoin": "round"}));
  const route = svgNode("polyline", {points: points(data.trip), fill: "none", stroke: "#7cecd0",
    "stroke-width": 4.5, "stroke-linecap": "round", "stroke-linejoin": "round"});
  map.append(route);
  for (const [x,y,tag] of [[startX,startY,"取餐点"],[endX,endY,"收货点"]]) {
    map.append(svgNode("circle", {cx:x,cy:y,r:10,fill:"#172933",stroke:"#bfffee","stroke-width":2}));
    map.append(svgNode("text", {x:x+14,y:y-11,fill:"#f0fffb","font-size":14,"font-weight":700,
      stroke:"#142d32","stroke-width":4,"paint-order":"stroke"}, tag));
  }
  const rider = svgNode("circle", {cx:startX,cy:startY,r:5.3,fill:"#fff1bf",stroke:"#2a3428","stroke-width":1.5});
  map.append(rider);
  container.replaceChildren(map);
  caption.textContent = "真实街道 · 示例路径约 " + data.km.toFixed(2) + " km · 骑手位置为演示估算";
  let left = 0, top = 0, width = data.width, height = data.height, drag = null;
  const sync = () => map.setAttribute("viewBox", [left,top,width,height].join(" "));
  const zoom = factor => {
    const nextWidth = Math.min(data.width * 1.7, Math.max(data.width / 3, width * factor));
    const nextHeight = nextWidth * data.height / data.width;
    left += (width-nextWidth)/2;
    top += (height-nextHeight)/2;
    width = nextWidth;
    height = nextHeight;
    sync();
  };
  zoomIn.addEventListener("click", () => zoom(.77));
  zoomOut.addEventListener("click", () => zoom(1.3));
  reset.addEventListener("click", () => {
    [left,top,width,height] = [0,0,data.width,data.height];
    sync();
  });
  map.addEventListener("pointerdown", event => {
    if (event.pointerType === "touch" || event.button !== 0) return;
    drag = [event.clientX,event.clientY,left,top];
    map.setPointerCapture(event.pointerId);
  });
  map.addEventListener("pointermove", event => {
    if (!drag) return;
    const bounds = map.getBoundingClientRect();
    const scale = Math.max(width/bounds.width,height/bounds.height);
    left = drag[2] - (event.clientX-drag[0])*scale;
    top = drag[3] - (event.clientY-drag[1])*scale;
    sync();
  });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) map.addEventListener(event, () => { drag = null; });
  sync();
  const lengths = [0];
  for (let i = 1; i < data.trip.length; i++) {
    const a = data.trip[i-1], b = data.trip[i];
    lengths.push(lengths.at(-1) + Math.hypot(a[0]-b[0], a[1]-b[1]));
  }
  return state => {
    route.setAttribute("stroke", state.incident ? "#ffce88" : "#7cecd0");
    const progress = state.delivered_at ? 1
      : state.pickup_at ? Math.min(.97, (state.now-state.pickup_at)/(state.now-state.pickup_at+state.road)) : 0;
    const distance = lengths.at(-1)*progress;
    const index = Math.max(1, lengths.findIndex(length => length >= distance));
    const start = data.trip[index-1], end = data.trip[index];
    const fraction = (distance-lengths[index-1]) / (lengths[index]-lengths[index-1] || 1);
    rider.setAttribute("cx", start[0]+(end[0]-start[0])*fraction);
    rider.setAttribute("cy", start[1]+(end[1]-start[1])*fraction);
  };
}
