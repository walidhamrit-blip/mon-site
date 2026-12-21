import { Suspense } from "react";
import { SearchResults } from "@/components/search-results";

// Vitrine statique : la recherche se fait côté client à partir de ?q=,
// sur le catalogue embarqué.
export default function SearchPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-[1326px] px-4 mt-6 py-10" />}>
      <SearchResults />
    </Suspense>
  );
}
