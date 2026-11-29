// The AI button and the real AI-key check (the shared AI Settings, as Genie saves them), not a stand-in.
import { getFeatureOptions } from "../../core/options/options_storage";
import { addChangeExplanationButton } from "./change_explanation_button";

jest.mock("../../core/options/options_storage", () => ({ getFeatureOptions: jest.fn() }));

const page = () => `<div class="input-group"><input type="text" id="wpSummary" maxlength="150" value=""></div>`;

async function aiButtonWith(settings, { useAi = true } = {}) {
  getFeatureOptions.mockReset();
  if (settings instanceof Error) getFeatureOptions.mockRejectedValue(settings);
  else getFeatureOptions.mockResolvedValue(settings);
  document.body.innerHTML = page();
  const button = addChangeExplanationButton(document, { useAi, load: async () => ({}) });
  await button.aiReady;
  return document.getElementById("wbe-suggest-summary-ai-button");
}

describe("the AI button shows only with an AI key", () => {
  test.each([
    ["no AI settings saved", undefined],
    ["nothing filled in", {}],
    ["a provider chosen, no key", { aiProvider: "claude" }],
    ["a blank key", { openAIKey: "   " }],
    ["Ollama Cloud without a key", { aiProvider: "ollama", ollamaWhere: "cloud" }],
  ])("none: %s", async (_, settings) => {
    expect(await aiButtonWith(settings)).toBeNull();
    expect(getFeatureOptions).toHaveBeenCalledWith("chat");
  });

  test("none when the settings can't be read", async () => {
    expect(await aiButtonWith(new Error("storage gone"))).toBeNull();
  });

  test.each([
    ["an OpenAI key", { openAIKey: "sk-test" }],
    ["a Claude key, OpenAI still selected", { aiProvider: "openai", claudeKey: "sk-ant-test" }],
    ["Ollama on this computer (needs no key)", { aiProvider: "ollama" }],
  ])("shown: %s", async (_, settings) => {
    expect((await aiButtonWith(settings))?.textContent).toBe("AI");
  });

  test("none with a key when the AI option is off (and the settings aren't read)", async () => {
    expect(await aiButtonWith({ openAIKey: "sk-test" }, { useAi: false })).toBeNull();
    expect(getFeatureOptions).not.toHaveBeenCalled();
  });
});
