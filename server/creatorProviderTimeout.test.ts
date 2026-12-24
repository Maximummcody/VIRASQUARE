import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestOpenAiStructuredText } from "./openaiProvider";

const request = {
  messages: [{ role: "user" as const, content: "Creator test" }],
  schemaName: "creator_test",
  schema: { type: "object" },
};
const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv("OPENAI_API_KEY", "offline-test-only");
  vi.stubEnv("VIRASQUARE_TEST_OPENAI_FAILURE", "");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock
    .mockReset()
    .mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"test":true}' } }],
        }),
        { status: 200 }
      )
    );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Creator opt-in provider timeout", () => {
  it("does not attach any timeout signal to established requests", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    expect(await requestOpenAiStructuredText(request)).toBe('{"test":true}');
    expect(timeout).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![1]).not.toHaveProperty("signal");
  });

  it("attaches the requested bounded timeout only when the new Creator path supplies it", async () => {
    const signal = new AbortController().signal;
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(signal);
    await requestOpenAiStructuredText({ ...request, timeoutMs: 90_000 });
    expect(timeout).toHaveBeenCalledWith(90_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![1]).toHaveProperty("signal", signal);
  });
});
