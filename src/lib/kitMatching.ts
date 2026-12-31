import { createKitMatching } from "@lemo/model-library/kitMatching";
import { kitLines } from "./kitLines";
import { hasKitTranslation, displayKitTitle, kitNameAliases } from "./kitText";
import { hasTraits, normalizeSearchTerm } from "./searchTerms";
import { codeTerm, gradeTerm, kitGroups, kitIntent, kitTerms, normalizeCodes, regularTerm, specialEdition, versionTerm } from "./kitQuery";

export { KIT_PAGE_SIZE, fields, type KitQuery } from "@lemo/model-library/kitMatching";
export { kitTerms, kitGroups } from "./kitQuery";
export const {
  needsKitIndex, kitSearchText, kitConditions, kitMatcher, matchesKit, orderKits,
} = createKitMatching({
  kitLines, hasKitTranslation, displayKitTitle, kitNameAliases, hasTraits, normalizeSearchTerm,
  codeTerm, gradeTerm, kitGroups, kitIntent, kitTerms, normalizeCodes, regularTerm,
  specialEdition, versionTerm,
});
