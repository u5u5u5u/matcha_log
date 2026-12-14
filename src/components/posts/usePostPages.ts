"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { PostCursor, PostPage } from "@/types/post";

type LoadedPage = { firstPage: PostPage; page: PostPage };
type ListSnapshot = { viewKey: string; loaded: LoadedPage; scrollY: number };
type LoadPage = (cursor: PostCursor) => Promise<PostPage | { error: string }>;
export type PageLoadState = "idle" | "loading" | "error";

const snapshots = new Map<string, ListSnapshot>();

function pageWithFreshHead(firstPage: PostPage, loaded: LoadedPage | null): PostPage {
  if (!loaded) return firstPage;
  if (loaded.firstPage === firstPage) return loaded.page;

  // A server refresh can shift the first page. Keep only rows beyond its new boundary.
  const last = firstPage.nextCursor;
  if (!last) return firstPage;
  const remaining = loaded.page.posts.filter(post =>
    post.createdAt < last.createdAt || (post.createdAt === last.createdAt && post.id > last.id),
  );
  return remaining.length
    ? { posts: [...firstPage.posts, ...remaining], nextCursor: loaded.page.nextCursor }
    : firstPage;
}

export function usePostPages(firstPage: PostPage, loadPage: LoadPage, viewKey: string) {
  const [loaded, setLoaded] = useState<LoadedPage | null>(null);
  const [status, setStatus] = useState<PageLoadState>("idle");
  const [restoreY, setRestoreY] = useState<number | null>(null);
  const inFlight = useRef(false);
  const page = pageWithFreshHead(firstPage, loaded);

  useLayoutEffect(() => {
    const snapshot = snapshots.get(window.history.state?.matchaPostList);
    if (snapshot?.viewKey === viewKey) {
      setLoaded(snapshot.loaded);
      setRestoreY(snapshot.scrollY);
    }
  }, [viewKey]);

  useLayoutEffect(() => {
    if (restoreY === null) return;
    const frame = requestAnimationFrame(() => {
      window.scrollTo(0, restoreY);
      setRestoreY(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [restoreY]);

  const loadMore = useCallback(async () => {
    const cursor = page.nextCursor;
    if (!cursor || inFlight.current) return;
    inFlight.current = true;
    setStatus("loading");
    try {
      const next = await loadPage(cursor);
      if ("error" in next) {
        setStatus("error");
        return;
      }
      setLoaded(current => {
        const previous = current?.page ?? page;
        const ids = new Set(previous.posts.map(post => post.id));
        return {
          firstPage: current?.firstPage ?? firstPage,
          page: {
            posts: [...previous.posts, ...next.posts.filter(post => !ids.has(post.id))],
            nextCursor: next.nextCursor,
          },
        };
      });
      setStatus("idle");
    } catch {
      setStatus("error");
    } finally {
      inFlight.current = false;
    }
  }, [firstPage, loadPage, page]);

  function rememberPosition() {
    // The history entry identifies this visit. Keep the post data in memory for Back.
    const historyState = window.history.state;
    const entry = historyState?.matchaPostList ?? crypto.randomUUID();
    window.history.replaceState({ ...historyState, matchaPostList: entry }, "");
    snapshots.delete(entry);
    snapshots.set(entry, { viewKey, loaded: { firstPage, page }, scrollY: window.scrollY });
    if (snapshots.size > 6) snapshots.delete(snapshots.keys().next().value!);
  }

  function removePost(id: string) {
    setLoaded(current => {
      const visible = pageWithFreshHead(firstPage, current);
      return { firstPage, page: { ...visible, posts: visible.posts.filter(post => post.id !== id) } };
    });
  }

  return {
    posts: page.posts,
    hasMore: page.nextCursor !== null,
    status,
    restoring: restoreY !== null,
    loadMore,
    rememberPosition,
    removePost,
  };
}
