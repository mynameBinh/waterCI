const assert = require("node:assert/strict");
const test = require("node:test");
const {
  appendChatProgressStep,
  createChatProgressParser,
  extractChatProgress,
  hasMeaningfulChatProgress,
} = require("../src/components/assistant/chatProgress.js");

test("extracts AI-generated progress updates while keeping them out of the reply", () => {
  const updates = [];
  const parser = createChatProgressParser((step) => updates.push(step));
  const output = [
    parser.push("Before [[CHAT_PROG"),
    parser.push('RESS]]{"title":"Sizing the diagram","summary":"Checking its labeled dimensions."}'),
    parser.push("[[/CHAT_PROGRESS]]After"),
    parser.finish(),
  ].join("");

  assert.equal(output, "Before After");
  assert.deepEqual(updates, [
    {
      id: "model-1",
      title: "Sizing the diagram",
      summary: "Checking its labeled dimensions.",
    },
  ]);
});

test("handles multiple progress updates and limits displayed text", () => {
  const longTitle = "T".repeat(100);
  const longSummary = "S".repeat(220);
  const parsed = extractChatProgress(
    '[[CHAT_PROGRESS]]{"title":"Review","summary":"Checking the request."}[[/CHAT_PROGRESS]]\n' +
      `[[CHAT_PROGRESS]]{"title":"${longTitle}","summary":"${longSummary}"}[[/CHAT_PROGRESS]]Answer`,
  );

  assert.equal(parsed.steps.length, 2);
  assert.equal(parsed.steps[1].title.length, 80);
  assert.equal(parsed.steps[1].summary.length, 180);
  assert.match(parsed.text, /Answer$/);
  assert.doesNotMatch(parsed.text, /CHAT_PROGRESS/);
});

test("drops malformed or incomplete progress markup instead of exposing it", () => {
  const malformed = extractChatProgress(
    'Answer [[CHAT_PROGRESS]]{"title":"missing summary"}[[/CHAT_PROGRESS]] end',
  );
  const incomplete = extractChatProgress(
    'Answer [[CHAT_PROGRESS]]{"title":"unfinished"',
  );

  assert.equal(malformed.steps.length, 0);
  assert.equal(malformed.text, "Answer  end");
  assert.equal(incomplete.text, "Answer ");
});

test("deduplicates progress steps and reports whether a stage exists", () => {
  const [step] = extractChatProgress(
    '[[CHAT_PROGRESS]]{"title":"Check","summary":"Check the relevant facts."}[[/CHAT_PROGRESS]]',
  ).steps;
  const steps = appendChatProgressStep([], step);

  assert.equal(appendChatProgressStep(steps, step).length, 1);
  assert.equal(hasMeaningfulChatProgress(steps), true);
  assert.equal(hasMeaningfulChatProgress([]), false);
});
