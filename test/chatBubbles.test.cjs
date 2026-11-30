const assert = require("node:assert/strict");
const test = require("node:test");
const {
  splitAssistantBubbles,
  stripAssistantBubbleMarkers,
} = require("../src/components/assistant/chatBubbles.js");

test("splits only explicit standalone markers into complete bubbles", () => {
  assert.deepEqual(
    splitAssistantBubbles("Mình hiểu ý bạn.\n[[CHAT_BUBBLE]]\nMình sẽ giữ nguyên phần còn lại."),
    ["Mình hiểu ý bạn.", "Mình sẽ giữ nguyên phần còn lại."],
  );
});

test("uses complete paragraph breaks when the model omits explicit markers", () => {
  assert.deepEqual(
    splitAssistantBubbles("Mình hiểu yêu cầu của bạn.\n\nMình sẽ giữ nguyên những phần còn phù hợp."),
    ["Mình hiểu yêu cầu của bạn.", "Mình sẽ giữ nguyên những phần còn phù hợp."],
  );
});

test("does not split code, document blocks, lists, or inline marker text", () => {
  const content = [
    "```text",
    "[[CHAT_BUBBLE]]",
    "```",
    "",
    ":::doc Ghi chú",
    "[[CHAT_BUBBLE]]",
    ":::",
    "",
    ":::file docx \"Kế hoạch\"",
    "[[CHAT_BUBBLE]]",
    ":::",
    "",
    "- Mục một",
    "[[CHAT_BUBBLE]]",
    "- Mục hai",
    "",
    "Nội dung [[CHAT_BUBBLE]] nằm giữa câu.",
    "[[CHAT_BUBBLE]]",
    "Đoạn mới.",
  ].join("\n");

  const bubbles = splitAssistantBubbles(content);
  assert.equal(bubbles.length, 2);
  assert.ok(!bubbles[0].includes("[[CHAT_BUBBLE]]"));
  assert.match(bubbles[0], /- Mục một\n- Mục hai/);
  assert.equal(bubbles[1], "Đoạn mới.");
});

test("keeps prose attached to a list instead of breaking its instructions apart", () => {
  assert.deepEqual(
    splitAssistantBubbles("Các bước cần làm:\n\n- Bước một\n- Bước hai\n\nLàm theo thứ tự này."),
    ["Các bước cần làm:\n\n- Bước một\n- Bước hai\n\nLàm theo thứ tự này."],
  );
});

test("hides a partial marker while the response is streaming", () => {
  assert.deepEqual(
    splitAssistantBubbles("Câu đầu.\n[[CHAT_BUB", true),
    ["Câu đầu.\n"],
  );
});

test("removes structural markers before using assistant history as plain text", () => {
  assert.equal(
    stripAssistantBubbleMarkers("Câu đầu.\n[[CHAT_BUBBLE]]\nCâu sau."),
    "Câu đầu.\n\nCâu sau.",
  );
});
