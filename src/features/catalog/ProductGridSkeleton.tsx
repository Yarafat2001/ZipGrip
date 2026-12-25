export function ProductGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4"
      aria-label="Loading products"
      aria-busy="true"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface"
        >
          <div className="aspect-[4/3] w-full bg-cream" />
          <div className="space-y-3 p-4">
            <div className="h-3 w-20 rounded bg-cream" />
            <div className="h-5 w-3/4 rounded bg-cream" />
            <div className="h-3 w-full rounded bg-cream" />
            <div className="flex items-center justify-between border-t border-line pt-4">
              <div className="h-5 w-16 rounded bg-cream" />
              <div className="h-8 w-20 rounded-lg bg-cream" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
