import { shared, setShared } from "herdr";

const ITEMS = "snippet.items";
// 목록 팝업이 보낼 스니펫을 여기에 두면 푸터 copy가 꺼내 보낸다.
// 팝업은 닫히면서 진행 중인 호출이 끊길 수 있어, 계속 살아 있는 푸터가 hc send를 맡는다.
export const OUTBOX = "snippet.send";
// 푸터 Snippet 칩(my-workspace-status)이 누른 위치와 그때 포커스된 터미널을 남긴다: { x, top, terminal }.
export const ANCHOR = "snippet.anchor";

/** @returns {{ id: string, name: string, text: string }[]} */
export function items() {
  const v = shared(ITEMS);
  return Array.isArray(v) ? v : [];
}

export function saveItems(list) {
  setShared(ITEMS, list);
}

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// 이름이 비어 있으면 내용의 첫 줄을 이름으로 보여 준다.
export function labelOf(s) {
  return s.name.trim() || s.text.split("\n").find((l) => l.trim())?.trim() || "(빈 스니펫)";
}
