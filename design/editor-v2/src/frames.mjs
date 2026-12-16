import { storyFrames } from "./story.mjs";
import { screenFrames } from "./screens.mjs";
import { otherFrames } from "./other.mjs";
import { inspectorFrames } from "./inspector.mjs";
export const frames = [...storyFrames, ...screenFrames, ...otherFrames, ...inspectorFrames].sort((a, b) => (a.id < b.id ? -1 : 1));
