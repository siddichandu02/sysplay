/**
 * Site footer: what SysPlay is in one line, the privacy promise (everything
 * runs locally) and a link to the source.
 */
import { Link } from 'react-router-dom';

/** Public source repository. */
const SOURCE_URL = 'https://github.com/siddichandu02/sysplay';

/** The footer shown under every page. */
export function SiteFooter() {
  return (
    <footer className="mx-auto mt-auto w-full max-w-6xl px-6 pt-16 pb-10">
      <div className="flex flex-col gap-6 border-t border-line pt-8 text-sm text-mist sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-[46ch]">
          <p className="font-display text-base font-semibold text-ink">SysPlay</p>
          <p className="mt-1.5">
            Runs entirely in your browser. No accounts and no tracking; your progress stays on this
            device.
          </p>
        </div>
        <ul className="flex gap-5">
          <li>
            <Link to="/kit" className="rounded transition-colors hover:text-ink">
              Design kit
            </Link>
          </li>
          <li>
            <a
              href={SOURCE_URL}
              target="_blank"
              rel="noreferrer"
              className="rounded transition-colors hover:text-ink"
            >
              Source on GitHub
            </a>
          </li>
        </ul>
      </div>
    </footer>
  );
}
