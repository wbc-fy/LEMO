import { createKitRecommendations } from "@lemo/model-library/kitRecommendations";
import { kitFeatures, randomScore } from "./discovery";
import { kitLines } from "./kitLines";
import { releaseDays, today } from "./kitWatch";

export const {
  primaryLine, kitInterests, recommendKits,
} = createKitRecommendations({
  kitFeatures, randomScore, kitLines, releaseDays, today,
});
