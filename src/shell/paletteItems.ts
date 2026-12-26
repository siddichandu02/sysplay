/**
 * What the command palette can find: every lesson, every scenario, the
 * site's pages and a few actions. Built from the registries, so a new lesson
 * or scenario shows up here without any extra work.
 */
import { LESSONS, lessonPath } from '../lessons/registry';
import { SCENARIOS } from '../sim/scenarios';
import type { Accent } from '../ui/accent';
import { LEARNING_PATH, PROGRESS_PATH, scenarioPath, SITE_ROUTES } from './routes';
import type { Searchable } from './search';

/** Something the palette does instead of opening a page. */
export type PaletteAction = 'theme' | 'shortcuts';

/** The groups results are shown in, in this order when nothing is typed. */
export type PaletteGroup = 'Lessons' | 'Scenarios' | 'Pages' | 'Actions';

/** One entry in the palette. */
export interface PaletteItem extends Searchable {
  readonly id: string;
  readonly group: PaletteGroup;
  readonly accent: Accent;
  /** Where it leads, or what it does. */
  readonly target: { readonly path: string } | { readonly action: PaletteAction };
}

/** Pages that are not in the header nav but are worth finding. */
const EXTRA_PAGES: readonly PaletteItem[] = [
  {
    id: 'page-path',
    group: 'Pages',
    title: 'Learning path',
    detail: 'The lessons as chapters, and where to start if you know some already',
    keywords: ['roadmap', 'order', 'curriculum', 'start'],
    accent: 'messaging',
    target: { path: LEARNING_PATH },
  },
  {
    id: 'page-progress',
    group: 'Pages',
    title: 'Your progress',
    detail: 'The map of everything you finished, and your achievements',
    keywords: ['achievements', 'badges', 'map', 'done'],
    accent: 'messaging',
    target: { path: PROGRESS_PATH },
  },
];

/** Short lines for the pages in the nav. */
const PAGE_DETAILS: Readonly<Record<string, { detail: string; keywords: string[] }>> = {
  '/': { detail: 'The start page with a live system to poke', keywords: ['start', 'welcome'] },
  '/learn': { detail: 'All lessons in order', keywords: ['course', 'list'] },
  '/build': {
    detail: 'Build your own system and run traffic through it',
    keywords: ['canvas', 'board', 'sandbox', 'diagram'],
  },
  '/kit': {
    detail: 'The colours, type and components SysPlay is made of',
    keywords: ['design system', 'styles', 'components', 'colors', 'colours'],
  },
};

const ACTIONS: readonly PaletteItem[] = [
  {
    id: 'action-theme',
    group: 'Actions',
    title: 'Switch between dark and light',
    detail: 'Change the theme',
    keywords: ['theme', 'dark mode', 'light mode', 'colors'],
    accent: 'caching',
    target: { action: 'theme' },
  },
  {
    id: 'action-shortcuts',
    group: 'Actions',
    title: 'Keyboard shortcuts',
    detail: 'Every key SysPlay listens to',
    keywords: ['keys', 'hotkeys', 'help'],
    accent: 'caching',
    target: { action: 'shortcuts' },
  },
];

/** Every palette entry, in the order shown before anything is typed. */
export function paletteItems(): readonly PaletteItem[] {
  const lessons = LESSONS.map((lesson, index): PaletteItem => ({
    id: `lesson-${lesson.id}`,
    group: 'Lessons',
    title: lesson.title,
    detail: `Lesson ${index + 1} · ${lesson.summary}`,
    keywords: lesson.keywords,
    accent: lesson.accent,
    target: { path: lessonPath(lesson.id) },
  }));
  const scenarios = SCENARIOS.map((scenario): PaletteItem => ({
    id: `scenario-${scenario.id}`,
    group: 'Scenarios',
    title: scenario.title,
    detail: scenario.brief,
    keywords: ['scenario', 'design', 'challenge'],
    accent: 'storage',
    target: { path: scenarioPath(scenario.id) },
  }));
  const pages = SITE_ROUTES.map((route): PaletteItem => ({
    id: `page-${route.path}`,
    group: 'Pages',
    title: route.label,
    detail: PAGE_DETAILS[route.path]?.detail ?? '',
    keywords: PAGE_DETAILS[route.path]?.keywords ?? [],
    accent: route.light[0],
    target: { path: route.path },
  }));
  return [...lessons, ...scenarios, ...pages, ...EXTRA_PAGES, ...ACTIONS];
}
