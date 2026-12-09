export const markDoneChapters = {
  pending: { title: "Save pending", color: [212, 121, 0] },
  failed: { title: "Save failed", color: [204, 38, 80] },
  recovered: { title: "Retry succeeded", color: [5, 122, 184] },
} as const;
