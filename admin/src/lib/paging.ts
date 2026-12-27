import type { InfiniteData } from "@tanstack/react-query";

export const PAGE_SIZE = 100;

/** Where the next page starts, or undefined once a page comes back short. */
export function nextOffset(lastPage: unknown[], pages: unknown[][]): number | undefined {
  return lastPage.length < PAGE_SIZE ? undefined : pages.length * PAGE_SIZE;
}

/**
 * One list from all loaded pages. A row added or removed while the list is open
 * shifts the pages, so the same row can arrive twice.
 */
export function joinPages<T>(data: InfiniteData<T[]>, id: (row: T) => string | number): T[] {
  return [...new Map(data.pages.flat().map((row) => [id(row), row])).values()];
}
