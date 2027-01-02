import { displayKitTitle } from "@/lib/kitText";
import { matchesGroups, searchGroups } from "@/lib/searchTerms";
import { createSearchRank } from "@lemo/model-library/searchRank";

export const { rankMatches, rankSearchKits } = createSearchRank({ displayKitTitle, matchesGroups, searchGroups });
