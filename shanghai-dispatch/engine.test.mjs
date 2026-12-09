import assert from "node:assert/strict";
import test from "node:test";
import {depot, edges, roads, scenarios, shortestPath, runScenario, orderState} from "./engine.mjs";

for (const scene of scenarios) {
  test(scene.id + " completes all orders and respects vehicle capacity", () => {
    for (const strategy of ["nearest", "deadline"]) {
      const run = runScenario(scene, strategy);
      assert.equal(run.summary.completed, scene.orders.length);
      assert.equal(run.events.filter(event => ["delivery", "late"].includes(event.kind)).length, scene.orders.length);
      assert.equal(new Set(run.orders.map(order => order.id)).size, scene.orders.length);
      for (const frame of run.frames) {
        for (const vehicle of frame.vehicles) assert.ok(vehicle.load >= 0 && vehicle.load <= vehicle.capacity);
      }
      assert.equal(run.summary.late, run.orders.filter(order => orderState(order, 126) === "late").length);
    }
  });
}

test("shortest path avoids disabled bridge and handles a zero-length trip", () => {
  const bridge = edges.find(edge => edge.id === roads[0].id);
  assert.equal(shortestPath(bridge.a, bridge.b).legs[0].id, bridge.id);
  assert.ok(shortestPath(bridge.a, bridge.b, bridge.id).legs.every(leg => leg.id !== bridge.id));
  assert.deepEqual(shortestPath(depot, depot), {minutes: 0, legs: []});
});

test("incident preserves past history and no vehicle enters a closed edge", () => {
  for (const scene of scenarios) {
    for (const road of roads) {
      const closure = {...road, minute: scene.incident};
      const normal = runScenario(scene, "nearest");
      const replay = runScenario(scene, "nearest", closure);
      assert.deepEqual(replay.frames.slice(0, closure.minute), normal.frames.slice(0, closure.minute));
      assert.equal(replay.summary.completed, scene.orders.length);
      assert.equal(replay.events.filter(event => event.kind === "closure").length, 1);
      for (const frame of replay.frames.slice(closure.minute)) {
        for (const vehicle of frame.vehicles) {
          assert.ok(vehicle.route.every(leg => leg.id !== road.id || leg.start < closure.minute));
        }
      }
    }
  }
});

test("both policies replay deterministic but distinct decisions", () => {
  const scene = scenarios[0];
  const nearest = runScenario(scene, "nearest");
  const deadline = runScenario(scene, "deadline");
  assert.deepEqual(runScenario(scene, "nearest"), nearest);
  assert.notDeepEqual(deadline.orders.map(order => order.delivered), nearest.orders.map(order => order.delivered));
});
