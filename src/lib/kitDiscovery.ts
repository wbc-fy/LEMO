import { createKitDiscovery } from "@lemo/model-library/kitDiscovery";
import { affinity as visitAffinity, kitFeatures, randomScore } from "./discovery";
import { displayKitTitle, kitNameAliases } from "./kitText";
import { kitConditions } from "./kitMatching";
import { correctKitQuery, gradeTerm, kitIntent, kitTerms, normalizeCodes, specialEdition } from "./kitQuery";
import { normalizeSearchTerm } from "./searchTerms";
import { releaseDays, type Watch } from "./kitWatch";

export { sortOptions, type MatchKind, type Candidate, type Facet, type LibrarySort, type SearchMatch, type KitHints } from "@lemo/model-library/kitDiscovery";
export type Taste = import("@lemo/model-library/kitDiscovery").Taste<Watch>;
export const {
  selectKits, kitHints, orderLibrary,
} = createKitDiscovery<Watch>({
  visitAffinity, kitFeatures, randomScore, displayKitTitle, kitNameAliases, kitConditions,
  correctKitQuery, gradeTerm, kitIntent, kitTerms, normalizeCodes, specialEdition,
  normalizeSearchTerm, releaseDays,
});
