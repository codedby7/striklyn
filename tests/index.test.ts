import { describe, expect, test } from "bun:test";
import worker from "../src/index";

describe("worker", () => {
  test("GET /health is a liveness response with no data", async () => {
    const response = await worker.fetch(
      new Request("https://example.test/health"),
      {} as Env,
      {} as ExecutionContext,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });

  test("scheduled handler is a no-op during setup", async () => {
    await expect(worker.scheduled({} as ScheduledController, {} as Env, {} as ExecutionContext)).resolves.toBeUndefined();
  });
});
