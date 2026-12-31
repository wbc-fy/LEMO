import { createKitQuery } from "@lemo/model-library/kitQuery";
import { normalizeSearchTerm, searchGroups } from "./searchTerms";
import lexicon from "./kitSearchTerms.json" with { type: "json" };

export const {
  normalizeCodes, partSearchTerms, kitTerms, kitGroups, contentGroups, correctKitQuery, kitIntent,
  specialEdition, gradeTerm, versionTerm, codeTerm, regularTerm,
} = createKitQuery(lexicon, normalizeSearchTerm, searchGroups);
