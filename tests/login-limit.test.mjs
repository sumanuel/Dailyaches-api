import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { startApi } from "./helpers.mjs";

let api;
before(async () => {
  api = await startApi();
});
after(() => api?.stop());

const login = (email, password) =>
  api.request("POST", "/auth/login", { body: { email, password } });

const failTimes = async (email, times) => {
  const statuses = [];
  for (let i = 0; i < times; i += 1) statuses.push((await login(email, "wrong-one")).status);
  return statuses;
};

describe("limit of login attempts", () => {
  test("blocks after five failures, even with the right password", async () => {
    const user = await api.seedUser();
    assert.deepEqual(await failTimes(user.email, 5), [401, 401, 401, 401, 401]);

    const blocked = await login(user.email, user.password);
    assert.equal(blocked.status, 429);
    assert.match(JSON.stringify(blocked.body), /Too many attempts/);
  });

  test("does not block other accounts", async () => {
    const locked = await api.seedUser();
    const other = await api.seedUser();
    await failTimes(locked.email, 6);
    assert.equal((await login(other.email, other.password)).status, 200);
  });

  test("starts again after a good login", async () => {
    const user = await api.seedUser();
    await failTimes(user.email, 4);
    assert.equal((await login(user.email, user.password)).status, 200);
    assert.deepEqual(await failTimes(user.email, 4), [401, 401, 401, 401]);
  });

  test("counts parallel attempts too", async () => {
    const user = await api.seedUser();
    const results = await Promise.all(
      Array.from({ length: 12 }, () => login(user.email, "wrong-one")),
    );
    assert.equal(results.filter((r) => r.status === 401).length, 5);
    assert.equal(results.filter((r) => r.status === 429).length, 7);
  });

  test("also counts emails that do not exist", async () => {
    const email = `nadie.${Date.now()}@example.test`;
    await failTimes(email, 5);
    assert.equal((await login(email, "wrong-one")).status, 429);
  });
});
