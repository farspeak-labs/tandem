import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startService, type RunningService } from "../src/server";

let services: RunningService[] = [];
afterEach(async () => {
  for (const s of services) await s.close();
  services = [];
});

const tmp = () => mkdtempSync(join(tmpdir(), "tandem-chat-"));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup() {
  const home = tmp();
  const s = await startService({ home, port: 0, inboxDir: join(home, "inbox") });
  services.push(s);
  const file = join(tmp(), "plan.md");
  writeFileSync(file, "# Plan\n\n## Phase 2\n\nShip it.\n");
  const opened = await api(s, "/api/open", { path: file, show: false, actor: "claude" });
  return { s, file, docId: opened.docId as string, cursor: opened.cursor as number };
}

async function api(s: RunningService, path: string, body?: unknown) {
  const res = await fetch(s.url + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: `Bearer ${s.token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return res.json() as Promise<Record<string, any>>;
}

describe("chat", () => {
  it("wakes a --chat wait with the message and its context, then shows the agent reading until it answers", async () => {
    const { s, file, docId, cursor } = await setup();
    const waiting = api(s, "/api/wait", { path: file, since: cursor, chat: true, actor: "claude" });
    await sleep(100);
    expect((await api(s, `/api/docs/${docId}/chat`)).presence).toEqual({ listening: ["claude"], reading: [] });

    const context = { quote: "Ship it.", section: "Phase 2", round: 1 };
    await api(s, `/api/docs/${docId}/chat`, { body: "Why now?", context, actor: "Ryan" });
    const woke = await waiting;
    expect(woke.events).toHaveLength(1);
    expect(woke.events[0]).toMatchObject({ type: "chat.message", role: "reviewer", by: "Ryan", body: "Why now?", context });
    expect((await api(s, `/api/docs/${docId}/chat`)).presence.reading).toEqual(["claude"]);

    await api(s, `/api/docs/${docId}/chat`, { role: "agent", body: "Because the trial ends Friday.", context: { on: "Ship it." }, actor: "claude" });
    const { messages, presence } = await api(s, `/api/docs/${docId}/chat`);
    expect(presence.reading).toEqual([]);
    expect(messages.map((m: any) => [m.role, m.body])).toEqual([
      ["reviewer", "Why now?"],
      ["agent", "Because the trial ends Friday."],
    ]);
  });

  it("a wait without --chat ignores chat; unheard messages arrive with Finish review", async () => {
    const { s, file, docId, cursor } = await setup();
    await api(s, `/api/docs/${docId}/chat`, { body: "Heard live?", actor: "Ryan" });
    const quiet = await api(s, "/api/wait", { path: file, since: cursor, timeoutSeconds: 0.3 });
    expect(quiet).toMatchObject({ timedOut: true, events: [] });

    const waiting = api(s, "/api/wait", { path: file, since: cursor });
    await api(s, `/api/docs/${docId}/review`, { outcome: "comment", actor: "Ryan" });
    const done = await waiting;
    expect(done.events.map((e: any) => e.type)).toEqual(["review.completed"]);
    expect(done.events[0].chat.map((m: any) => m.body)).toEqual(["Heard live?"]);
  });

  it("messages an agent already heard don't repeat at Finish review", async () => {
    const { s, file, docId, cursor } = await setup();
    const waiting = api(s, "/api/wait", { path: file, since: cursor, chat: true, actor: "claude" });
    await sleep(50);
    await api(s, `/api/docs/${docId}/chat`, { body: "One", actor: "Ryan" });
    const woke = await waiting;
    const again = api(s, "/api/wait", { path: file, since: woke.cursor, chat: true, actor: "claude" });
    await sleep(50);
    await api(s, `/api/docs/${docId}/review`, { outcome: "approve", actor: "Ryan" });
    const done = await again;
    expect(done.events[0]).toMatchObject({ type: "review.completed", outcome: "approve", chat: [] });
  });

  it("sends an unaddressed message to every listening agent, and an @mention only to that agent", async () => {
    const { s, file, docId, cursor } = await setup();
    const a = api(s, "/api/wait", { path: file, since: cursor, chat: true, actor: "claude" });
    const b = api(s, "/api/wait", { path: file, since: cursor, chat: true, actor: "grok" });
    await sleep(100);
    expect((await api(s, `/api/docs/${docId}/chat`)).presence.listening).toEqual(["claude", "grok"]);
    await api(s, `/api/docs/${docId}/chat`, { body: "Both of you?", actor: "Ryan" });
    expect((await a).events[0].body).toBe("Both of you?");
    expect((await b).events[0].body).toBe("Both of you?");

    const cursor2 = (await api(s, `/api/docs/${docId}/chat`)).messages.at(-1).sequence;
    const a2 = api(s, "/api/wait", { path: file, since: cursor2, chat: true, actor: "claude", timeoutSeconds: 0.6 });
    const b2 = api(s, "/api/wait", { path: file, since: cursor2, chat: true, actor: "grok", timeoutSeconds: 0.6 });
    await sleep(50);
    await api(s, `/api/docs/${docId}/chat`, { body: "@Grok just you", actor: "Ryan" });
    expect((await b2).events[0].body).toBe("@Grok just you");
    expect((await a2).timedOut).toBe(true);
  });
});
