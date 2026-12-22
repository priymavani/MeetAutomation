import { parseBrowserChat } from "../backend/monthly/browser.js";
import test from "node:test";
test("A colon in the room vote label does not hide the script", () => {
  const title = "60-second presentation script";
  const data = parseBrowserChat(
    [title],
    [
      {
        role: "assistant",
        content:
          "5. 60-Second Presentation Script (Room Vote: Pin It or Rewind)\n[0:00–0:10] Intro\n6. Checklist",
      },
    ],
  );
  assert.equal(data.fields[0].text, "[0:00–0:10] Intro");
});
import assert from "node:assert/strict";
test("Shared Gemini headings, real links and media are distinct from suggestions", () => {
  const titles = [
    "Colour palette",
    "Detailed 2027 plan",
    "Nano Banana generation prompt",
    "Actual follow-up prompts",
    "Google Document link",
    "Gemini planning conversation link",
    "Actual Nano Banana session link",
    "Original motivational track",
  ];
  const data = parseBrowserChat(
    titles,
    [
      {
        role: "assistant",
        content:
          "Color Palette:\nBlue\nRed\nDetailed 2027 Plan (Quarter-by-Quarter)\nQ1: Ship\n2. Nano Banana — Board\nNano Banana Generation Prompt:\nBuild a poster\nActual Follow-Up Prompts (Use to iterate):\nMake brighter",
        links: ["https://docs.google.com/document/d/demo/edit"],
      },
      { role: "user", content: "Build a poster" },
      { role: "assistant", content: "Poster", image: true },
    ],
    "https://share.gemini.google/demo",
  );
  assert.equal(data.fields.length, 6);
  assert.equal(data.fields[0].text, "Blue\nRed");
  assert.equal(data.fields[2].text, "Build a poster");
  assert.ok(!data.fields.some((f) => f.title.includes("follow-up")));
});
