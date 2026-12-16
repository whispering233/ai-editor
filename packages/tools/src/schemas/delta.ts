import { Type, type Static } from "typebox";
import { strictObject, stringEnum } from "./helpers.js";

export const deltaOpSchema = stringEnum(["set", "update", "add", "remove"] as const);

export const deltaChangeSchema = strictObject({
  field: Type.String(),
  op: deltaOpSchema,
  from: Type.Optional(Type.Union([Type.String(), Type.Number(), Type.Null()])),
  to: Type.Optional(Type.Union([Type.String(), Type.Number(), Type.Null()])),
  value: Type.Optional(Type.Union([Type.String(), Type.Number()])),
});

export const computeStateArgsSchema = strictObject({
  target_type: Type.String(),
  target_id: Type.String(),
  at_node_id: Type.String(),
});

export type ComputeStateArgs = Static<typeof computeStateArgsSchema>;

export const getDeltaHistoryArgsSchema = strictObject({
  target_type: Type.String(),
  target_id: Type.String(),
});

export type GetDeltaHistoryArgs = Static<typeof getDeltaHistoryArgsSchema>;
