import { cabinetQueries } from "@lemo/cabinet/filters";
import { q } from "@lemo/api-client/records";

export type { CabinetPageQuery } from "@lemo/cabinet/filters";
export const { ownedQuery, virtualQuery, setQuery } = cabinetQueries(q);
