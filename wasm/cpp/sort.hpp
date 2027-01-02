#pragma once

/** Sorts up to `N` items by `score`, highest first. Those with the same score stay in order. */
template <int N, typename T>
void sortByScore(T* items, int count) {
  constexpr int RUN = 8;
  for (int start = 0; start < count; start += RUN) {
    int end = start + RUN < count ? start + RUN : count;
    for (int i = start + 1; i < end; i++) {
      T item = items[i];
      int at = i;
      for (; at > start && items[at - 1].score < item.score; at--) items[at] = items[at - 1];
      items[at] = item;
    }
  }

  T other[N];
  T *from = items, *to = other;
  for (int width = RUN; width < count; width *= 2) {
    for (int start = 0; start < count; start += 2 * width) {
      int middle = start + width < count ? start + width : count;
      int end = start + 2 * width < count ? start + 2 * width : count;
      int left = start, right = middle;
      for (int i = start; i < end; i++) {
        bool isLeft = left < middle && (right >= end || from[left].score >= from[right].score);
        to[i] = isLeft ? from[left++] : from[right++];
      }
    }
    T* swap = from;
    from = to;
    to = swap;
  }
  if (from == items) return;
  for (int i = 0; i < count; i++) items[i] = from[i];
}
