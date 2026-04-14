import type { MvpTaskListItem } from "./types";

export function reconcileHiddenTaskIds(hiddenTaskIds: string[], tasks: Array<Pick<MvpTaskListItem, "id">>) {
  if (hiddenTaskIds.length === 0) {
    return hiddenTaskIds;
  }

  const currentTaskIds = new Set(tasks.map((task) => task.id));
  const next = hiddenTaskIds.filter((taskId) => currentTaskIds.has(taskId));
  return next.length === hiddenTaskIds.length ? hiddenTaskIds : next;
}
