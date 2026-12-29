// A page opened before the first data arrives: its title where it will be,
// and a few quiet rows where the list will be. The rows wait a beat before
// they show, so a quick load never flashes them.

import { PageHead } from './PageHead.tsx';

export function PageSkeleton({ className, title, rows = 6, about = false }: { className: string; title: React.ReactNode; rows?: number; /** The page has a line under its name. */ about?: boolean }) {
  return (
    <div className={`page ${className}`} aria-busy="true">
      <PageHead title={title} about={about ? '' : undefined} />
      <div className="skel-rows" aria-hidden>
        {Array.from({ length: rows }, (_, i) => (
          <span key={i} style={{ width: `${[62, 48, 70, 40, 56, 66, 44, 58][i % 8]}%` }} />
        ))}
      </div>
    </div>
  );
}
