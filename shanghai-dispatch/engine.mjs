export const END_MINUTE = 126;

const gridX = [54, 145, 240, 340, 445, 552, 652, 744];
const gridY = [48, 121, 203, 288, 370, 449];
const key = (row, col) => row * gridX.length + col;
export const nodes = gridY.flatMap((y, row) => gridX.map(
  (x, col) => ({id: key(row, col), x, y})
));
export const depot = key(4, 2);

function makeEdge(a, b) {
  const length = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y);
  return {id: a + "-" + b, a, b, km: length / 95, minutes: Math.ceil(length / 26)};
}

export const edges = [];
for (let row = 0; row < gridY.length; row++) {
  for (let col = 0; col < gridX.length; col++) {
    const start = key(row, col);
    if (col < gridX.length - 1 && (col !== 3 || [0, 2, 4, 5].includes(row))) {
      edges.push(makeEdge(start, key(row, col + 1)));
    }
    if (row < gridY.length - 1) edges.push(makeEdge(start, key(row + 1, col)));
  }
}
const adjacency = nodes.map(() => []);
for (const edge of edges) {
  adjacency[edge.a].push({edge, next: edge.b});
  adjacency[edge.b].push({edge, next: edge.a});
}

export const roads = [
  {id: key(2, 3) + "-" + key(2, 4), label: "中央桥"},
  {id: key(4, 3) + "-" + key(4, 4), label: "南岸桥"},
  {id: key(1, 5) + "-" + key(2, 5), label: "东港大道"},
];

const base = [
  [4, 1, 22, "西岸三号楼"], [5, 2, 19, "市集南门"], [3, 3, 44, "中央图书馆"],
  [1, 1, 25, "北城公寓"], [2, 4, 30, "中央桥东"], [4, 5, 32, "南岸广场"],
  [1, 6, 41, "望海街 18 号"], [2, 6, 51, "东港商务区"], [0, 7, 48, "滨江办公楼"],
  [2, 0, 39, "学府西门"], [3, 6, 70, "河滨 7 号"], [0, 4, 57, "北岸艺廊"],
  [4, 6, 66, "栈桥园区"], [0, 2, 37, "北城花园"],
];
const cases = [
  {id: "morning", label: "早间混合配送", limitAdjust: 0, indexes: [0,1,2,3,4,5,6,7,8,9,10,11,12,13], road: 0, incident: 18},
  {id: "commerce", label: "商圈限时配送", limitAdjust: -6, indexes: [4,5,6,7,8,10,11,12,0,1], road: 1, incident: 12},
  {id: "bridge", label: "跨区桥梁维护", limitAdjust: 3, indexes: [2,4,5,6,7,9,10,11,12,13,8], road: 0, incident: 15},
];

export const scenarios = cases.map(scene => ({
  ...scene,
  orders: scene.indexes.map(i => {
    const [row, col, due, label] = base[i];
    return {id: String(i + 1).padStart(3, "0"), node: key(row, col), due: due + scene.limitAdjust, label};
  }),
}));

export const strategies = {
  nearest: {label: "距离优先", short: "距离", color: "#8facc1"},
  deadline: {label: "截止时间优先", short: "时限", color: "#52f0c6"},
};
const fleets = [
  {id: "01", color: "#58e8c2", capacity: 4},
  {id: "02", color: "#f6bf77", capacity: 4},
  {id: "03", color: "#b4a4ff", capacity: 3},
];

export function shortestPath(from, to, blocked) {
  const distance = Array(nodes.length).fill(Infinity);
  const previous = Array(nodes.length).fill(null);
  const visited = new Set();
  distance[from] = 0;
  while (visited.size < nodes.length) {
    let current = -1;
    for (const node of nodes) {
      if (!visited.has(node.id) && distance[node.id] < (current < 0 ? Infinity : distance[current])) current = node.id;
    }
    if (current < 0) return null;
    if (current === to) {
      const legs = [];
      while (current !== from) {
        const leg = previous[current];
        legs.unshift(leg);
        current = leg.from;
      }
      return {minutes: distance[to], legs};
    }
    visited.add(current);
    for (const {edge, next} of adjacency[current]) {
      const candidate = distance[current] + edge.minutes;
      if (edge.id === blocked || candidate >= distance[next]) continue;
      distance[next] = candidate;
      previous[next] = {...edge, from: current, to: next};
    }
  }
  return null;
}

function chooseOrder(vehicle, orders, blocked, strategy) {
  const options = orders.filter(order => order.vehicle === null).map(order => ({
    order, path: shortestPath(vehicle.node, order.node, blocked),
  })).filter(option => option.path);
  const byTime = (a, b) => a.path.minutes - b.path.minutes;
  options.sort((a, b) => strategy === "deadline"
    ? a.order.due - b.order.due || byTime(a, b)
    : byTime(a, b) || a.order.due - b.order.due);
  return options[0]?.order ?? null;
}

function routeToTarget(vehicle, blocked) {
  if (vehicle.target === null) return [];
  const from = vehicle.leg?.to ?? vehicle.node;
  const route = shortestPath(from, vehicle.target, blocked)?.legs ?? [];
  return vehicle.leg ? [vehicle.leg, ...route] : route;
}

function vehicleView(vehicle, minute, blocked) {
  const route = routeToTarget(vehicle, blocked);
  const leg = vehicle.leg;
  const progress = leg ? (minute - leg.start) / leg.minutes : 0;
  const start = nodes[vehicle.node];
  const end = nodes[leg?.to ?? vehicle.node];
  return {
    id: vehicle.id, color: vehicle.color, capacity: vehicle.capacity, load: vehicle.load,
    trip: vehicle.trip, task: vehicle.order?.id ?? null, goal: vehicle.target,
    km: vehicle.km + (leg ? leg.km * progress : 0),
    x: start.x + (end.x - start.x) * progress, y: start.y + (end.y - start.y) * progress,
    route, crossing: leg?.id ?? null,
  };
}

export function runScenario(scene, strategy, closure = null) {
  const vehicles = fleets.map(fleet => ({
    ...fleet, node: depot, load: fleet.capacity, km: 0, trip: 1, leg: null, order: null, target: null,
  }));
  const orders = scene.orders.map(order => ({...order, vehicle: null, assigned: null, delivered: null}));
  const frames = [];
  const events = [{minute: 0, kind: "start", text: "车队开始配送"}];
  for (let minute = 0; minute <= END_MINUTE; minute++) {
    const blocked = closure && minute >= closure.minute ? closure.id : null;
    if (blocked && minute === closure.minute) events.push({minute, kind: "closure", text: closure.label + "封闭"});
    for (const vehicle of vehicles) {
      if (vehicle.leg && vehicle.leg.end <= minute) {
        vehicle.node = vehicle.leg.to;
        vehicle.km += vehicle.leg.km;
        vehicle.leg = null;
      }
      if (vehicle.leg) continue;
      if (vehicle.target === vehicle.node) {
        if (vehicle.order) {
          vehicle.order.delivered = minute;
          events.push({minute, kind: minute > vehicle.order.due ? "late" : "delivery", text: "订单 #" + vehicle.order.id + " 签收"});
          vehicle.load--;
        } else {
          vehicle.load = vehicle.capacity;
          vehicle.trip++;
          events.push({minute, kind: "reload", text: "车辆 " + vehicle.id + " 返回补货"});
        }
        vehicle.target = null;
        vehicle.order = null;
      }
      if (vehicle.target === null && orders.some(order => order.delivered === null && order.vehicle === null)) {
        if (!vehicle.load && vehicle.node !== depot) {
          vehicle.target = depot;
        } else {
          if (!vehicle.load) {
            vehicle.load = vehicle.capacity;
            vehicle.trip++;
          }
          const order = chooseOrder(vehicle, orders, blocked, strategy);
          if (order) {
            order.vehicle = vehicle.id;
            order.assigned = minute;
            vehicle.order = order;
            vehicle.target = order.node;
          }
        }
      }
      const nextLeg = routeToTarget(vehicle, blocked)[0];
      if (nextLeg) vehicle.leg = {...nextLeg, start: minute, end: minute + nextLeg.minutes};
    }
    const views = vehicles.map(vehicle => vehicleView(vehicle, minute, blocked));
    frames.push({minute, blocked, vehicles: views, km: views.reduce((sum, vehicle) => sum + vehicle.km, 0)});
  }
  const completed = orders.filter(order => order.delivered !== null);
  const late = completed.filter(order => order.delivered > order.due).length;
  return {
    orders, frames, events,
    summary: {completed: completed.length, late, unresolved: orders.length - completed.length, km: frames.at(-1).km},
  };
}

export function orderState(order, minute) {
  if (order.delivered !== null && order.delivered <= minute) {
    return order.delivered > order.due ? "late" : "done";
  }
  if (order.delivered === null || order.delivered > order.due) return "risk";
  return order.assigned !== null && order.assigned <= minute ? "active" : "waiting";
}

export function clock(minute) {
  return String(9 + Math.floor(minute / 60)).padStart(2, "0") + ":" + String(minute % 60).padStart(2, "0");
}
