import { Skeleton } from "@/components/ui/skeleton";

export default function PublicLoading() {
  return (
    <main id="main-content" tabIndex={-1} aria-busy="true" className="section-shell min-h-[70vh] py-12 sm:py-16">
      <p role="status" className="sr-only">Loading the page…</p>
      <Skeleton className="h-10 w-96 max-w-full" />
      <Skeleton className="mt-5 h-4 w-full max-w-2xl" />
      <div className="mt-10 grid gap-5 lg:grid-cols-2">
        {[1, 2].map((card) => (
          <div key={card} className="surface-panel p-6">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="mt-6 h-40 w-full" />
          </div>
        ))}
      </div>
    </main>
  );
}
