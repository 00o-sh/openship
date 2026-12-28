import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QueueBase, QueueOptions } from "bullmq";

const observed = vi.hoisted(() => ({
  queues: [] as QueueBase[],
  /** Sorted sets and hashes BullMQ left in Redis. */
  sets: new Map<string, Map<string, number>>(),
  hashes: new Map<string, Record<string, string>>(),
}));

vi.mock("../src/engine/config/env", () => ({ env: { REDIS_URL: "redis://unused.invalid" } }));
vi.mock("ioredis", async () => {
  const { EventEmitter } = await import("node:events");
  return {
    default: class extends EventEmitter {
      disconnect() {}
      async zrange(key: string) {
        return [...(observed.sets.get(key) ?? [])].flatMap(([member, score]) => [
          member,
          String(score),
        ]);
      }
      async hexists(key: string, field: string) {
        return field in (observed.hashes.get(key) ?? {}) ? 1 : 0;
      }
      multi() {
        const transaction = {
          zrem(key: string, member: string) {
            observed.sets.get(key)?.delete(member);
            return transaction;
          },
          del(...keys: string[]) {
            for (const key of keys) observed.hashes.delete(key);
            return transaction;
          },
          async exec() {
            return [];
          },
        };
        return transaction;
      }
    },
  };
});
vi.mock("bullmq", async (importOriginal) => {
  const actual = await importOriginal<typeof import("bullmq")>();
  const { EventEmitter } = await import("node:events");
  class OfflineConnection extends EventEmitter {
    async close() {}
  }
  // Exercise BullMQ's real option defaults and key/client naming without Redis I/O.
  function queue(name: string, options: QueueOptions) {
    const instance = new actual.QueueBase(
      name,
      options,
      actual.createRedisBackendFactory({
        Connection: OfflineConnection as unknown as typeof actual.RedisConnection,
      }),
    );
    observed.queues.push(instance);
    return instance;
  }
  return {
    ...actual,
    Queue: class {
      constructor(name: string, options: QueueOptions) {
        return queue(name, options);
      }
    },
    Worker: class {
      constructor(name: string, _processor: unknown, options: QueueOptions) {
        return queue(name, options);
      }
    },
  };
});

import { BullMQJobRunner } from "../src/engine/lib/job-runner/bullmq";

const runners: BullMQJobRunner[] = [];
beforeEach(() => {
  observed.queues.length = 0;
  observed.sets.clear();
  observed.hashes.clear();
});
afterEach(async () => {
  await Promise.all(runners.splice(0).map((runner) => runner.shutdown()));
  vi.unstubAllEnvs();
});

const REPEAT = "bull:backup-recurring:repeat";
const DELAYED = "bull:backup-recurring:delayed";

/** A repeatable job as BullMQ 5 stored it, or a job scheduler (with an iteration count). */
function stored(key: string, next: number, fields: Record<string, string>) {
  const nextRun = `repeat:${key}:${next}`;
  observed.sets.set(REPEAT, (observed.sets.get(REPEAT) ?? new Map()).set(key, next));
  observed.sets.set(DELAYED, (observed.sets.get(DELAYED) ?? new Map()).set(nextRun, next));
  observed.hashes.set(`${REPEAT}:${key}`, fields);
  observed.hashes.set(`bull:backup-recurring:${nextRun}`, { name: fields.name! });
}

async function start() {
  vi.stubEnv("OPENSHIP_INSTANCE_NAMESPACE", undefined);
  const runner = new BullMQJobRunner();
  runners.push(runner);
  await runner.start({ processRun: async () => {} });
  const recurring = observed.queues.find(
    (queue) => queue.name === "backup-recurring",
  ) as unknown as Record<"upsertJobScheduler" | "removeJobScheduler", ReturnType<typeof vi.fn>>;
  recurring.upsertJobScheduler = vi.fn().mockResolvedValue({ id: "new-job" });
  recurring.removeJobScheduler = vi.fn().mockResolvedValue(true);
  return { runner, recurring };
}

describe("BullMQ recurring cleanup", () => {
  it("replaces the schedule when a cron edit reschedules the same job", async () => {
    const { runner, recurring } = await start();
    for (const cronExpression of ["0 4 * * *", "0 1 * * *"]) {
      await runner.scheduleRecurring({ jobId: "policy:1", cronExpression, onTick: async () => {} });
      expect(recurring.upsertJobScheduler).toHaveBeenLastCalledWith(
        "policy:1",
        { pattern: cronExpression },
        expect.objectContaining({ name: "policy:1", data: { jobId: "policy:1" } }),
      );
    }
  });

  it("normalizes existing schedules for the queue and Redis workers", async () => {
    const { runner, recurring } = await start();
    const cronExpression = "0,0 9 1-31 * MON";
    await runner.scheduleRecurring({ jobId: "policy:1", cronExpression, onTick: async () => {} });
    expect(recurring.upsertJobScheduler).toHaveBeenCalledWith(
      "policy:1",
      { pattern: "0 9 * * MON" },
      expect.objectContaining({ name: "policy:1" }),
    );
    const worker = observed.queues.at(-1)!;
    const next = (worker.opts as QueueOptions).settings!.repeatStrategy!;
    expect(await next(Date.parse("2026-09-01T00:00:00Z"), { pattern: cronExpression, tz: "UTC" }))
      .toBe(Date.parse("2026-09-07T09:00:00Z"));
  });

  it("keeps a working schedule when its replacement is invalid", async () => {
    const { runner, recurring } = await start();
    await expect(runner.scheduleRecurring({
      jobId: "policy:1",
      cronExpression: "70 * * * *",
      onTick: async () => {},
    })).rejects.toThrow();
    expect(recurring.removeJobScheduler).not.toHaveBeenCalled();
    expect(recurring.upsertJobScheduler).not.toHaveBeenCalled();
  });

  it("removes the schedule on disable", async () => {
    const { runner, recurring } = await start();
    await runner.removeRecurring("policy:1");
    expect(recurring.removeJobScheduler).toHaveBeenCalledWith("policy:1");
  });

  it("drops the repeatables and queued runs an older version left in Redis", async () => {
    stored("deadbeef", 1000, { name: "policy:1", pattern: "0 4 * * *" });
    const { runner } = await start();
    await runner.removeRecurring("policy:1");
    expect(observed.sets.get(REPEAT)!.size).toBe(0);
    expect(observed.sets.get(DELAYED)!.size).toBe(0);
    expect(observed.hashes.size).toBe(0);
  });

  it("leaves job schedulers and their queued runs alone", async () => {
    stored("policy:2", 2000, { name: "policy:2", pattern: "0 2 * * *", ic: "1" });
    stored("deadbeef", 1000, { name: "policy:1", pattern: "0 4 * * *" });
    const { runner } = await start();
    await runner.scheduleRecurring({
      jobId: "policy:1",
      cronExpression: "0 1 * * *",
      onTick: async () => {},
    });
    expect([...observed.sets.get(REPEAT)!.keys()]).toEqual(["policy:2"]);
    expect([...observed.sets.get(DELAYED)!.keys()]).toEqual(["repeat:policy:2:2000"]);
    expect([...observed.hashes.keys()]).toEqual([
      `${REPEAT}:policy:2`,
      "bull:backup-recurring:repeat:policy:2:2000",
    ]);
  });
});
