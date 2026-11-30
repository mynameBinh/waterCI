const CHAT_BUBBLE_MARKER = "[[CHAT_BUBBLE]]";
const PREVIOUS_BLOCK_LINE = /^(?:[-*+]\s|\d+[.)]\s|>\s|\||#{1,6}\s|```|:::)/;
const NEXT_BLOCK_LINE = /^(?:[-*+]\s|\d+[.)]\s|>\s|\||```|:::)/;

function stripIncompleteMarker(text) {
  const lineStart = text.lastIndexOf("\n") + 1;
  const tail = text.slice(lineStart);
  const trimmed = tail.trimStart();
  if (
    trimmed.length > 0 &&
    trimmed.length < CHAT_BUBBLE_MARKER.length &&
    CHAT_BUBBLE_MARKER.startsWith(trimmed) &&
    tail.trimEnd() === trimmed
  ) {
    return text.slice(0, lineStart);
  }
  return text;
}

function nonEmptyLine(lines) {
  return lines.map((line) => line.trim()).find(Boolean);
}

function isSafeBoundary(previous, next) {
  return Boolean(
    previous &&
      next &&
      !PREVIOUS_BLOCK_LINE.test(previous.trim()) &&
      !NEXT_BLOCK_LINE.test(next.trim()),
  );
}

function splitAssistantBubbles(value, streaming = false) {
  let text = String(value || "").replace(/\r\n/g, "\n");
  if (streaming) text = stripIncompleteMarker(text);
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) || [];
  const chunks = [""];
  let inFence = false;
  let inStructuredBlock = false;
  let split = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!inFence && !inStructuredBlock && trimmed === CHAT_BUBBLE_MARKER) {
      const previous = nonEmptyLine(chunks[chunks.length - 1].split("\n").reverse());
      const next = nonEmptyLine(lines.slice(i + 1));
      if (!isSafeBoundary(previous, next)) {
        continue;
      }
      if (chunks[chunks.length - 1].trim()) chunks.push("");
      split = true;
      continue;
    }

    if ((inFence || inStructuredBlock) && trimmed === CHAT_BUBBLE_MARKER) continue;
    if (!trimmed && !inFence && !inStructuredBlock) {
      const previous = nonEmptyLine(chunks[chunks.length - 1].split("\n").reverse());
      const next = nonEmptyLine(lines.slice(i + 1));
      if (isSafeBoundary(previous, next) && chunks[chunks.length - 1].trim()) {
        chunks.push("");
        split = true;
        continue;
      }
    }
    if (!inStructuredBlock && /^```/.test(trimmed)) {
      inFence = !inFence;
    } else if (
      !inFence &&
      !inStructuredBlock &&
      /^:::(?:doc|file)\b/i.test(trimmed)
    ) {
      inStructuredBlock = true;
    } else if (!inFence && inStructuredBlock && trimmed === ":::") {
      inStructuredBlock = false;
    }
    chunks[chunks.length - 1] += line;
  }

  if (!split) return [text.split(CHAT_BUBBLE_MARKER).join("")];
  return chunks
    .map((chunk) => chunk.trim().split(CHAT_BUBBLE_MARKER).join(""))
    .filter(Boolean);
}

function stripAssistantBubbleMarkers(value) {
  return splitAssistantBubbles(value).join("\n\n");
}

module.exports = { splitAssistantBubbles, stripAssistantBubbleMarkers };
