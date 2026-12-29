import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";

const MIGRATION = await Bun.file("migrations/0001_init.sql").text();

function freshDb(): Database {
  const db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(MIGRATION);
  db.exec(`
    INSERT INTO chat_groups (chat_id, created_at) VALUES (-910001, 1);
    INSERT INTO group_settings (chat_id, effective_date, timezone)
      VALUES (-910001, '2026-01-01', 'UTC');
    INSERT INTO members (chat_id, user_id, name, counted_from)
      VALUES (-910001, 42, 'Asha', '2026-01-01');
  `);
  return db;
}

describe("D1 initial schema migration", () => {
  test("creates all 8 tables and 5 indexes", () => {
    const db = freshDb();
    const tables = db
      .query(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all() as Array<{ name: string }>;
    expect(tables.map((r) => r.name)).toEqual([
      "chat_groups",
      "day_goals",
      "days",
      "goals",
      "group_settings",
      "jobs",
      "member_days",
      "members",
    ]);

    const indexes = db
      .query("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%' ORDER BY name")
      .all() as Array<{ name: string }>;
    expect(indexes.map((r) => r.name)).toEqual([
      "idx_day_goals_goal",
      "idx_day_goals_member",
      "idx_goals_owner",
      "idx_jobs_due",
      "idx_member_days_member",
    ]);
    db.close();
  });

  test("enforces goal title length between 1 and 80", () => {
    const db = freshDb();
    expect(() =>
      db.query("INSERT INTO goals (chat_id, user_id, title) VALUES (-910001, 42, '')").run(),
    ).toThrow();
    expect(() =>
      db
        .query("INSERT INTO goals (chat_id, user_id, title) VALUES (-910001, 42, ?)")
        .run("a".repeat(81)),
    ).toThrow();
    db.query("INSERT INTO goals (chat_id, user_id, title) VALUES (-910001, NULL, ?)").run(
      "a".repeat(80),
    );
    expect(
      (db.query("SELECT count(*) AS n FROM goals").get() as { n: number }).n,
    ).toBe(1);
    db.close();
  });

  test("enforces enum checks on settings, days, member_days, day_goals and jobs", () => {
    const db = freshDb();
    expect(() =>
      db.query("UPDATE group_settings SET reminder_on = 2 WHERE chat_id = -910001").run(),
    ).toThrow();
    expect(() =>
      db
        .query("INSERT INTO days (id, chat_id, local_date, status) VALUES (1, -910001, '2026-01-01', 'bogus')")
        .run(),
    ).toThrow();
    db.query(
      "INSERT INTO days (id, chat_id, local_date, status) VALUES (1, -910001, '2026-01-01', 'open')",
    ).run();
    expect(() =>
      db
        .query("INSERT INTO member_days (day_id, chat_id, user_id, result) VALUES (1, -910001, 42, 'bogus')")
        .run(),
    ).toThrow();
    db.query(
      "INSERT INTO member_days (day_id, chat_id, user_id, result) VALUES (1, -910001, 42, 'missed')",
    ).run();
    expect(() =>
      db
        .query("INSERT INTO jobs (chat_id, kind, local_date, status, run_after) VALUES (-910001, 'open', '2026-01-01', 'bogus', 1)")
        .run(),
    ).toThrow();
    db.query("INSERT INTO goals (chat_id, user_id, title) VALUES (-910001, NULL, 'Study')").run();
    const goalId = (db.query("SELECT id FROM goals").get() as { id: number }).id;
    expect(() =>
      db
        .query("INSERT INTO day_goals (day_id, chat_id, user_id, goal_id, done) VALUES (1, -910001, 42, ?, 2)")
        .run(goalId),
    ).toThrow();
    db.close();
  });

  test("enforces primary and unique keys", () => {
    const db = freshDb();
    db.query(
      "INSERT INTO days (id, chat_id, local_date, status) VALUES (1, -910001, '2026-01-02', 'open')",
    ).run();
    expect(() =>
      db
        .query("INSERT INTO days (id, chat_id, local_date, status) VALUES (2, -910001, '2026-01-02', 'open')")
        .run(),
    ).toThrow();
    db.query(
      "INSERT INTO jobs (chat_id, kind, local_date, status, run_after) VALUES (-910001, 'open', '2026-01-03', 'pending', 1)",
    ).run();
    expect(() =>
      db
        .query("INSERT INTO jobs (chat_id, kind, local_date, status, run_after) VALUES (-910001, 'open', '2026-01-03', 'pending', 2)")
        .run(),
    ).toThrow();
    db.query(
      "INSERT INTO member_days (day_id, chat_id, user_id, result) VALUES (1, -910001, 42, 'met')",
    ).run();
    expect(() =>
      db
        .query("INSERT INTO member_days (day_id, chat_id, user_id, result) VALUES (1, -910001, 42, 'missed')")
        .run(),
    ).toThrow();
    db.query("INSERT INTO goals (chat_id, user_id, title) VALUES (-910001, NULL, 'Study')").run();
    const goalId = (db.query("SELECT id FROM goals").get() as { id: number }).id;
    db.query(
      "INSERT INTO day_goals (day_id, chat_id, user_id, goal_id, done) VALUES (1, -910001, 42, ?, 1)",
    ).run(goalId);
    expect(() =>
      db
        .query("INSERT INTO day_goals (day_id, chat_id, user_id, goal_id, done) VALUES (1, -910001, 42, ?, 0)")
        .run(goalId),
    ).toThrow();
    db.close();
  });

  test("cascades deletes from chat_groups", () => {
    const db = freshDb();
    db.query(
      "INSERT INTO jobs (chat_id, kind, local_date, status, run_after) VALUES (-910001, 'settle', '2026-01-05', 'done', 1)",
    ).run();
    db.query("DELETE FROM chat_groups WHERE chat_id = -910001").run();
    expect(db.query("SELECT count(*) AS n FROM members").get()).toEqual({ n: 0 });
    expect(db.query("SELECT count(*) AS n FROM jobs").get()).toEqual({ n: 0 });
    db.close();
  });
});
