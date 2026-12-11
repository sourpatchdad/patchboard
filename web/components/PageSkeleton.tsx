// A page opened before the first data arrives: its title where it will be,
// and a few quiet rows where the list will be. The rows wait a beat before
// they show, so a quick load never flashes them.

export function PageSkeleton({ className, title, rows = 6 }: { className: string; title: React.ReactNode; rows?: number }) {
  return (
    <div className={`page ${className}`} aria-busy="true">
      <div className="page-head">
        <h1 className="page-title">{title}</h1>
      </div>
      <div className="skel-rows" aria-hidden>
        {Array.from({ length: rows }, (_, i) => (
          <span key={i} style={{ width: `${[62, 48, 70, 40, 56, 66, 44, 58][i % 8]}%` }} />
        ))}
      </div>
    </div>
  );
}
