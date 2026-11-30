const OPEN = "[[CHAT_PROGRESS]]";
const CLOSE = "[[/CHAT_PROGRESS]]";
const MAX_STATUS_CHARS = 2048;

function partialMarkerSuffixLength(value, marker) {
  const max = Math.min(value.length, marker.length - 1);
  for (let length = max; length > 0; length--) {
    if (value.endsWith(marker.slice(0, length))) return length;
  }
  return 0;
}

function cleanField(value, maxLength) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function parseStatus(payload, id) {
  let value;
  try {
    value = JSON.parse(payload);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const title = cleanField(value.title, 80);
  const summary = cleanField(value.summary, 180);
  return title && summary ? { id, title, summary } : null;
}

function createChatProgressParser(onProgress) {
  let buffer = "";
  let statusBuffer = "";
  let insideStatus = false;
  let oversized = false;
  let finished = false;
  let sequence = 0;

  function push(chunk) {
    if (finished) return "";
    buffer += String(chunk || "");
    let visible = "";

    while (true) {
      if (!insideStatus) {
        const start = buffer.indexOf(OPEN);
        if (start >= 0) {
          visible += buffer.slice(0, start);
          buffer = buffer.slice(start + OPEN.length);
          statusBuffer = "";
          oversized = false;
          insideStatus = true;
          continue;
        }
        const hold = partialMarkerSuffixLength(buffer, OPEN);
        visible += buffer.slice(0, buffer.length - hold);
        buffer = buffer.slice(buffer.length - hold);
        break;
      }

      const end = buffer.indexOf(CLOSE);
      if (end >= 0) {
        if (!oversized) {
          statusBuffer += buffer.slice(0, end);
          const step = parseStatus(statusBuffer, `model-${sequence + 1}`);
          if (step) {
            sequence++;
            onProgress?.(step);
          }
        }
        buffer = buffer.slice(end + CLOSE.length);
        statusBuffer = "";
        oversized = false;
        insideStatus = false;
        continue;
      }

      const hold = partialMarkerSuffixLength(buffer, CLOSE);
      const part = buffer.slice(0, buffer.length - hold);
      if (!oversized) {
        if (statusBuffer.length + part.length <= MAX_STATUS_CHARS) {
          statusBuffer += part;
        } else {
          statusBuffer = "";
          oversized = true;
        }
      }
      buffer = buffer.slice(buffer.length - hold);
      break;
    }

    return visible;
  }

  function finish() {
    if (finished) return "";
    finished = true;
    if (insideStatus) {
      buffer = "";
      statusBuffer = "";
      return "";
    }
    const hold = partialMarkerSuffixLength(buffer, OPEN);
    const visible = buffer.slice(0, buffer.length - hold);
    buffer = "";
    return visible;
  }

  return { push, finish };
}

function extractChatProgress(text) {
  const steps = [];
  const parser = createChatProgressParser((step) => steps.push(step));
  const visible = parser.push(String(text || "")) + parser.finish();
  return { text: visible, steps };
}

function appendChatProgressStep(steps, step) {
  const current = Array.isArray(steps) ? steps : [];
  if (!step || current.some((item) => item.id === step.id)) return current;
  return [...current, step];
}

// Cập nhật tại chỗ theo id (dùng cho tiến trình thật: đang suy nghĩ -> đã suy nghĩ, đang tìm -> đã tìm)
function upsertChatProgressStep(steps, step) {
  const current = Array.isArray(steps) ? steps : [];
  if (!step || !step.id) return current;
  const clean = {
    id: String(step.id),
    kind: step.kind,
    title: String(step.title || "").slice(0, 160),
    summary: String(step.summary || "").slice(0, 4000),
    status: step.status,
  };
  const index = current.findIndex((item) => item.id === clean.id);
  if (index < 0) return [...current, clean];
  const next = current.slice();
  next[index] = { ...next[index], ...clean };
  return next;
}

function hasMeaningfulChatProgress(steps) {
  return Array.isArray(steps) && steps.length > 0;
}

module.exports = {
  appendChatProgressStep,
  createChatProgressParser,
  extractChatProgress,
  hasMeaningfulChatProgress,
  upsertChatProgressStep,
};