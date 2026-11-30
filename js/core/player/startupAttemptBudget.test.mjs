import test from "node:test";
import assert from "node:assert/strict";
import { StartupAttemptBudget } from "./startupAttemptBudget.js";

test("only advancing milestones restart the inactivity window", () => {
  const budget = new StartupAttemptBudget(0);
  assert.equal(budget.progress("buffer", 2, 12000), true);
  assert.equal(budget.progress("buffer", 2, 25000), false);
  assert.equal(budget.state(26999), "loading");
  assert.equal(budget.state(27000), "stalled");
  budget.progress("buffer", 3, 44000);
  assert.equal(budget.state(45000), "expired");
});

test("late fallback gets a window without exceeding sixty seconds", () => {
  const budget = new StartupAttemptBudget(0);
  budget.startFallback(40000);
  assert.equal(budget.deadline, 55000);
  assert.equal(budget.canStartFallback(55000), false);
  budget.restart(0);
  budget.startFallback(45000);
  assert.equal(budget.deadline, 60000);
  assert.equal(budget.canStartFallback(60000), false);
});

test("waiting for a browser gesture does not spend either deadline", () => {
  const budget = new StartupAttemptBudget(0);
  budget.pause(10000);
  assert.equal(budget.state(70000), "waiting-for-user");
  budget.resume(70000);
  assert.equal(budget.state(74999), "loading");
  assert.equal(budget.state(75000), "stalled");
});
