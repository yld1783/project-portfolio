const clearance = .06;
const ground = .02;

const treeApproach = [-3.05, ground, -1.15];
const waypoints = {
  bed: { approach: [-2.13, ground, 1.55], levels: [['bed', [-2.46,.19,.65]]] },
  sofa: { approach: [1.45, ground, -1.28], levels: [['sofa', [1.48,.68,-2.34]]] },
  perch: { approach: treeApproach, levels: [['tree-low',[-3.20,.82,-1.89]],['perch',[-3.61,1.59,-2.48]]] },
  window: { approach: treeApproach, levels: [['tree-low',[-3.20,.82,-1.89]],['perch',[-3.61,1.59,-2.48]],['window',[-2.45,1.945,-3.52]]] },
};

const routesBySupport = {};
for (const route of Object.values(waypoints)) {
  for (const [index, [name]] of route.levels.entries()) {
    routesBySupport[name] = { approach:route.approach, levels:route.levels.slice(0,index+1) };
  }
}

const floorHeight = (x,z) => x>-2.4&&x<3.18&&z>-.77&&z<2.99?.055:ground;
const metres = (a,b) => Math.hypot(a[0]-b[0],a[2]-b[2]);
const clamp = (n,range)=>Math.min(Math.max(n,range[0]),range[1]);

function crosses(from,to,rect) {
  let enter = 0, exit = 1;
  for (const [axis,min,max] of [[0,rect.x1,rect.x2],[2,rect.z1,rect.z2]]) {
    const change=to[axis]-from[axis];
    if (Math.abs(change)<1e-8) {
      if(from[axis]<=min||from[axis]>=max) return false;
      continue;
    }
    const a=(min-from[axis])/change,b=(max-from[axis])/change;
    enter=Math.max(enter,Math.min(a,b));
    exit=Math.min(exit,Math.max(a,b));
    if(enter>=exit) return false;
  }
  return enter<exit;
}

export function planner(obstacles,bounds) {
  const inside = (x,z,r)=>x>r.x1&&x<r.x2&&z>r.z1&&z<r.z2;
  const permitted = (x,z)=>x>=bounds.x[0]&&x<=bounds.x[1]&&z>=bounds.z[0]&&z<=bounds.z[1]&&!obstacles.some(r=>inside(x,z,r));
  const anchors = obstacles.flatMap(({x1,x2,z1,z2})=>[
    [x1-clearance,ground,z1-clearance],[x1-clearance,ground,z2+clearance],
    [x2+clearance,ground,z1-clearance],[x2+clearance,ground,z2+clearance],
  ]).filter(([x,,z])=>permitted(x,z));

  function accessible(point) {
    const x=clamp(point[0],bounds.x),z=clamp(point[2],bounds.z);
    if(permitted(x,z))return [x,floorHeight(x,z),z];
    const candidates = [...anchors];
    for(const r of obstacles.filter(r=>inside(x,z,r))) {
      candidates.push([r.x1-clearance,ground,z],[r.x2+clearance,ground,z],
        [x,ground,r.z1-clearance],[x,ground,r.z2+clearance]);
    }
    const nearest=candidates.filter(([a,,b])=>permitted(a,b)).sort((a,b)=>metres(a,[x,0,z])-metres(b,[x,0,z]))[0];
    return nearest ? [nearest[0],floorHeight(nearest[0],nearest[2]),nearest[2]] : null;
  }

  function walk(from,to,speed) {
    const end=accessible(to);
    if(!end||metres(from,end)<.015)return [];
    const clear=(a,b)=>!obstacles.some(r=>crosses(a,b,r));
    const points=[from,end,...anchors],distances=points.map(()=>Infinity),previous=points.map(()=>-1);
    const remaining=new Set(points.map((_,i)=>i));
    distances[0]=0;
    while(remaining.size) {
      let current=-1;
      for(const i of remaining)if(current<0||distances[i]<distances[current])current=i;
      if(!Number.isFinite(distances[current])||current===1)break;
      remaining.delete(current);
      for(const next of remaining) {
        const distance=distances[current]+metres(points[current],points[next]);
        if(distance<distances[next]&&clear(points[current],points[next])) {
          distances[next]=distance;
          previous[next]=current;
        }
      }
    }
    if(previous[1]===-1)return [];
    const nodes=[];
    for(let at=1;at!==0;at=previous[at]) {
      const [x,,z]=points[at];
      nodes.unshift({mode:'walk',to:[x,floorHeight(x,z),z],speed});
    }
    return nodes;
  }

  function route(from,support,destination,point,speed=1.24) {
    const origin=routesBySupport[support];
    const target=waypoints[destination];
    let shared=0;
    if(origin&&target) {
      while(origin.levels[shared]&&target.levels[shared]&&origin.levels[shared][0]===target.levels[shared][0])shared++;
    }
    const complete = [];
    const hop = ([slot,to]) => ({mode:'jump',slot,to});
    if(origin) {
      const down = origin.levels.slice(Math.max(shared-1,0),-1).reverse();
      complete.push(...down.map(hop));
      if(!shared)complete.push(hop([null,origin.approach]));
    }
    if(!shared) {
      const onGround=origin?origin.approach:from;
      const goal=target?target.approach:point;
      complete.push(...walk(onGround,goal,speed));
    }
    if(target)complete.push(...target.levels.slice(shared).map(hop));
    return complete;
  }
  return {route, floorHeight};
}

export const landingRoutes = waypoints;
