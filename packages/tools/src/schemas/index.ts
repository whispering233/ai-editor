import { Type } from "@earendil-works/pi-ai";

export const getDeductionMarksArgsSchema = Type.Object({}, { additionalProperties: false });

export * from "./entity.js";
export * from "./deduction.js";
export * from "./annotation.js";
export * from "./relation.js";
export * from "./outline.js";
export * from "./delta.js";
export * from "./reference.js";
export * from "./manuscript.js";
export * from "./practice.js";
export * from "./web-search.js";
export * from "./fetch.js";
export * from "./analysis.js";
export * from "./proposal.js";
