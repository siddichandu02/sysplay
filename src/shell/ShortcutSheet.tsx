/**
 * The shortcuts sheet: every key SysPlay listens to, grouped by where it
 * works. Opened with "?", from the command palette, or from the keyboard
 * button next to a sandbox's time controls.
 */
import { Dialog } from '../ui/Dialog';
import { setSheet, useOpenSheet } from './sheets';
import { shortcutGroups } from './shortcutGroups';

/** The sheet, mounted once at the top of the app. */
export function ShortcutSheet() {
  const open = useOpenSheet() === 'shortcuts';
  return (
    <Dialog
      open={open}
      onClose={() => setSheet(null)}
      label="Keyboard shortcuts"
      className="max-w-[46rem]"
    >
      <div className="flex items-center justify-between gap-4 border-b border-line py-4 pr-3 pl-6">
        <h2 className="font-display text-[1.25rem] font-semibold">Keyboard shortcuts</h2>
        <button
          type="button"
          onClick={() => setSheet(null)}
          aria-label="Close"
          className="grid size-10 cursor-pointer place-items-center rounded-full text-mist transition-colors duration-200 hover:bg-surface-hover hover:text-ink"
        >
          <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true" fill="none">
            <path
              d="M7 7l10 10M17 7L7 17"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
      {/* Scrolls on short screens, so it takes focus: arrow keys can scroll it then. */}
      <div
        tabIndex={0}
        role="group"
        aria-label="Every shortcut"
        className="grid max-h-[min(34rem,68vh)] gap-x-10 focus-visible:outline-offset-[-3px] gap-y-7 overflow-y-auto overscroll-contain px-6 pt-5 pb-7 sm:grid-cols-2"
      >
        {shortcutGroups().map((group) => (
          <section key={group.title} aria-label={group.title}>
            <h3 className="text-sm font-medium text-mist">{group.title}</h3>
            <dl className="mt-3 grid gap-2.5">
              {group.lines.map((line) => (
                <div key={line.label} className="flex items-center justify-between gap-4">
                  <dt className="text-[0.9375rem] text-ink">{line.label}</dt>
                  <dd className="flex shrink-0 gap-1">
                    {line.keys.map((key) => (
                      <kbd
                        key={key}
                        className="inline-grid h-7 min-w-7 place-items-center rounded-lg border border-line-strong bg-surface px-2 font-sans text-xs font-semibold text-ink shadow-[inset_0_-1px_0_var(--sp-line-strong)]"
                      >
                        {key}
                      </kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
