/**
 * Loads a lesson's content chunk. Results are cached for the visit, so going
 * back to a lesson shows it at once. If the chunk fails to load (an old tab
 * after a deploy, or the network dropped), the error comes back as state and
 * the app's new-version toast offers a reload.
 */
import { useEffect, useState } from 'react';
import type { LessonContent, LessonEntry } from '../types';

/** Where loading a lesson's content has got to. */
export type LessonLoad =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly content: LessonContent }
  | { readonly state: 'failed' };

const loaded = new Map<string, LessonContent>();

/** The content of `entry`, loading it if needed. */
export function useLessonContent(entry: LessonEntry): LessonLoad {
  const cached = loaded.get(entry.id);
  const [result, setResult] = useState<{ id: string; load: LessonLoad } | null>(null);

  useEffect(() => {
    if (loaded.has(entry.id)) return undefined;
    let live = true;
    entry.load().then(
      (module) => {
        // A failed chunk can resolve to nothing when the new-version handler
        // swallows the error, so treat a missing module as a failure too.
        if (!module?.default) {
          if (live) setResult({ id: entry.id, load: { state: 'failed' } });
          return;
        }
        loaded.set(entry.id, module.default);
        if (live) setResult({ id: entry.id, load: { state: 'ready', content: module.default } });
      },
      () => {
        if (live) setResult({ id: entry.id, load: { state: 'failed' } });
      },
    );
    return () => {
      live = false;
    };
  }, [entry]);

  if (cached) return { state: 'ready', content: cached };
  return result?.id === entry.id ? result.load : { state: 'loading' };
}
