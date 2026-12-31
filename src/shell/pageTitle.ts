/**
 * Browser tab titles. Every page but home reads "<page> | SysPlay"; the shell
 * sets it for top-level pages and pages below a route (a lesson, a scenario,
 * the learning path) set their own with usePageTitle, so the format lives in
 * one place.
 */
import { useEffect } from 'react';

/** Name used in page titles. */
export const SITE_NAME = 'SysPlay';
/** Home keeps the full title from index.html. */
export const HOME_TITLE = 'SysPlay: learn system design by playing with it';

/** The tab title for a page called `name`. */
export function pageTitle(name: string): string {
  return `${name} | ${SITE_NAME}`;
}

/** Sets the tab title to {@link pageTitle}(`name`) while the calling page is shown. */
export function usePageTitle(name: string): void {
  useEffect(() => {
    document.title = pageTitle(name);
  }, [name]);
}
