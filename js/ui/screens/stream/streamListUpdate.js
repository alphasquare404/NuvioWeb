// Streams arrive from sources one at a time. Painting the first source while
// the rest are still on the wire is useful, but rewriting the whole list for
// every arrival destroys every card already on screen: posters and addon logos
// are rebuilt and the list visibly blinks as it fills.
//
// Reuse rows by a stable key instead. A row that survives an update keeps its
// DOM node and is morphed in place; only new rows are inserted and removed rows
// dropped. Row indexes still change when a source is inserted above existing
// sources, so matched rows update their attributes and contents without being
// replaced.

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const COMMENT_NODE = 8;

export function streamListKey(node) {
  return node?.getAttribute?.("data-stream-list-key") || "";
}

/**
 * Decide which existing rows can be kept for the next list markup. `ok` is false
 * when the surviving rows would have to reorder relative to each other; the
 * caller then falls back to replacing the list.
 */
export function planStreamListUpdate(oldNodes = [], nextNodes = [], keyOf = streamListKey) {
  const oldByKey = new Map();
  for (const node of oldNodes) {
    const key = keyOf(node);
    if (!key) continue;
    const bucket = oldByKey.get(key);
    if (bucket) bucket.push(node);
    else oldByKey.set(key, [node]);
  }

  const reused = new Set();
  const morphs = [];
  const next = nextNodes.map((node) => {
    const key = keyOf(node);
    if (!key) return node;
    const bucket = oldByKey.get(key);
    if (!bucket) return node;
    const live = bucket.find(
      (candidate) => !reused.has(candidate) && candidate.tagName === node.tagName
    );
    if (!live) return node;
    reused.add(live);
    morphs.push([live, node]);
    return live;
  });

  const keptOld = oldNodes.filter((node) => reused.has(node));
  const reusedInNext = next.filter((node) => reused.has(node));
  const aligned =
    keptOld.length === reusedInNext.length &&
    keptOld.every((node, index) => node === reusedInNext[index]);

  return { ok: aligned, next, reused, morphs };
}

function syncAttributes(live, next) {
  for (const attribute of Array.from(next.attributes || [])) {
    if (live.getAttribute(attribute.name) !== attribute.value) {
      live.setAttribute(attribute.name, attribute.value);
    }
  }
  for (const attribute of Array.from(live.attributes || [])) {
    if (!next.hasAttribute(attribute.name)) {
      live.removeAttribute(attribute.name);
    }
  }
}

function childrenAlign(live, next) {
  const liveChildren = live.childNodes;
  const nextChildren = next.childNodes;
  if (!liveChildren || !nextChildren || liveChildren.length !== nextChildren.length) {
    return false;
  }
  for (let index = 0; index < liveChildren.length; index += 1) {
    const liveChild = liveChildren[index];
    const nextChild = nextChildren[index];
    if (liveChild.nodeType !== nextChild.nodeType) return false;
    if (liveChild.nodeType === ELEMENT_NODE && liveChild.tagName !== nextChild.tagName) {
      return false;
    }
  }
  return true;
}

function morphNode(live, next) {
  if (live.nodeType !== next.nodeType) {
    live.replaceWith(next);
    return;
  }
  if (live.nodeType === TEXT_NODE || live.nodeType === COMMENT_NODE) {
    if (live.nodeValue !== next.nodeValue) live.nodeValue = next.nodeValue;
    return;
  }
  if (live.nodeType !== ELEMENT_NODE) return;
  if (live.tagName !== next.tagName) {
    live.replaceWith(next);
    return;
  }
  if (live.outerHTML === next.outerHTML) return;

  syncAttributes(live, next);
  if (!childrenAlign(live, next)) {
    live.replaceChildren(...Array.from(next.childNodes));
    return;
  }

  const liveChildren = Array.from(live.childNodes);
  const nextChildren = Array.from(next.childNodes);
  for (let index = 0; index < liveChildren.length; index += 1) {
    morphNode(liveChildren[index], nextChildren[index]);
  }
}

/**
 * Apply `nextMarkup` to `list` while reusing rows that survived. Returns false
 * only when it could not decide an order without mutation; the caller can then
 * replace the list wholesale.
 */
export function reconcileStreamList(list, nextMarkup) {
  if (!list || typeof nextMarkup !== "string") return false;
  const template = list.ownerDocument?.createElement?.("template");
  if (!template?.content) return false;

  template.innerHTML = nextMarkup;
  const oldNodes = Array.from(list.children || []);
  const nextNodes = Array.from(template.content.children || []);
  const plan = planStreamListUpdate(oldNodes, nextNodes);
  if (!plan.ok) return false;

  for (const [live, nextNode] of plan.morphs) {
    morphNode(live, nextNode);
  }
  for (const node of oldNodes) {
    if (!plan.reused.has(node)) node.remove();
  }

  // The surviving rows are now in the same relative order as the new markup.
  // Walk both in step and insert only the rows that are genuinely new.
  let cursor = list.firstElementChild;
  for (const node of plan.next) {
    if (plan.reused.has(node)) {
      cursor = node.nextElementSibling;
    } else {
      list.insertBefore(node, cursor);
    }
  }
  return true;
}
