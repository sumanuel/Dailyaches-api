import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { startApi } from "./helpers.mjs";

let api;
before(async () => {
  api = await startApi();
});
after(() => api?.stop());

const createRecord = (user, extra = {}) =>
  api.request("POST", "/records", {
    token: user.token,
    body: { person_id: user.personId, pain_type_id: user.painTypeId, pain_level: 5, ...extra },
  });

const listRecords = async (user) =>
  (await api.request("GET", "/records", { token: user.token })).body.records;

const progressOf = async (user) =>
  (await api.request("GET", "/progress", { token: user.token })).body.progress;

describe("sending the same record twice", () => {
  test("keeps one record and counts it once", async () => {
    const user = await api.seedUser();
    const first = await createRecord(user, { client_id: "r-abc12345-xyz" });
    const again = await createRecord(user, { client_id: "r-abc12345-xyz" });

    assert.equal(first.status, 200);
    assert.equal(again.status, 200);
    assert.equal(again.body.record.id, first.body.record.id);
    assert.equal((await listRecords(user)).length, 1);
    assert.equal((await progressOf(user)).records_count, 1);
    assert.deepEqual(again.body.progress, first.body.progress);
  });

  test("holds when the retries arrive at the same time", async () => {
    const user = await api.seedUser();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => createRecord(user, { client_id: "r-parallel-001" })),
    );
    assert.ok(results.every((r) => r.status === 200));
    assert.equal(new Set(results.map((r) => r.body.record.id)).size, 1);
    assert.equal((await progressOf(user)).records_count, 1);
  });

  test("is per account", async () => {
    const a = await api.seedUser();
    const b = await api.seedUser();
    await createRecord(a, { client_id: "r-shared-0001" });
    await createRecord(b, { client_id: "r-shared-0001" });
    assert.equal((await listRecords(a)).length, 1);
    assert.equal((await listRecords(b)).length, 1);
  });

  test("without an id every request is a new record, as before", async () => {
    const user = await api.seedUser();
    await createRecord(user);
    await createRecord(user);
    assert.equal((await listRecords(user)).length, 2);
  });

  test("refuses an id that is too short, too long or odd", async () => {
    const user = await api.seedUser();
    for (const client_id of ["short", "x".repeat(65), "has spaces here", 12345678]) {
      assert.equal((await createRecord(user, { client_id })).status, 400, String(client_id));
    }
    assert.equal((await listRecords(user)).length, 0);
  });
});
