/**
 * What an address that leads nowhere shows: a short heading, a line on what
 * happened and a link back. Unknown pages, lessons and scenarios all use it,
 * so a mistyped or outdated link always says so instead of quietly showing
 * some other page.
 */
import { useEffect } from 'react';
import { Link } from 'react-router-dom';

/** Props for {@link NotFound}. */
export interface NotFoundProps {
  /** The page heading, e.g. "No lesson here". */
  heading: string;
  /** What is missing, as the subject of "doesn’t exist", e.g. "That lesson". */
  missing: string;
  /** Where the way back leads. */
  backTo: string;
  /** The words of the way back, e.g. "See all lessons". */
  backLabel: string;
}

/** A calm "nothing here" message with a way back. */
export function NotFound({ heading, missing, backTo, backLabel }: NotFoundProps) {
  return (
    <main className="relative mx-auto max-w-3xl px-6 pt-16 pb-24">
      <h1 className="text-headline font-semibold">{heading}</h1>
      <p className="mt-4 text-mist">
        {missing} doesn’t exist, or its address changed.{' '}
        <Link to={backTo} className="text-ink underline underline-offset-4">
          {backLabel}
        </Link>
        .
      </p>
    </main>
  );
}

/** The page for any address that isn't one of the site's pages. */
export function NotFoundPage() {
  useEffect(() => {
    document.title = 'Page not found | SysPlay';
  }, []);
  return (
    <NotFound
      heading="Nothing here"
      missing="That page"
      backTo="/"
      backLabel="Go to the home page"
    />
  );
}
