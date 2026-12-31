import { createKitText } from "@lemo/model-library/kitText";
import translations from "./kitNames.json" with { type: "json" };
import lexicon from "./kitSearchTerms.json" with { type: "json" };

export const {
  kitTitle, kitNameAliases, displayKitTitle, hasKitTranslation, kitIntroduction,
} = createKitText(translations, lexicon);
