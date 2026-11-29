import "server-only";

import { hasKeyFor, plannerModels } from "./planner";
import { isVoiceConfigured } from "./voice";

/** v0.1.0 excludes unlicensed video media; an env flag cannot enable it. */
export function isVideoExplainerEnabled(): boolean {
  return false;
}

/** Every configured model's provider key is set, and the narrator's too. */
export function canGenerateVideos(): boolean {
  return plannerModels().every(hasKeyFor) && isVoiceConfigured();
}
