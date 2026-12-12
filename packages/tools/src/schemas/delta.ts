import { Type, type Static } from "@earendil-works/pi-ai";
import { stringEnum } from "./helpers.js";

export const deltaOpSchema = stringEnum(["set", "update", "add", "remove"] as const);

export const deltaChangeSchema = Type.Object(
  {
    field: Type.String(),
    op: deltaOpSchema,
    from: Type.Optional(Type.Union([Type.String(), Type.Number(), Type.Null()])),
    to: Type.Optional(Type.Union([Type.String(), Type.Number(), Type.Null()])),
    value: Type.Optional(Type.Union([Type.String(), Type.Number()])),
  },
  { additionalProperties: false },
);

export const computeStateArgsSchema = Type.Object(
  {
    target_type: Type.String(),
    target_id: Type.String(),
    at_node_id: Type.String(),
  },
  { additionalProperties: false },
);

export type ComputeStateArgs = Static<typeof computeStateArgsSchema>;

export const getDeltaHistoryArgsSchema = Type.Object(
  {
    target_type: Type.String(),
    target_id: Type.String(),
  },
  { additionalProperties: false },
);

export type GetDeltaHistoryArgs = Static<typeof getDeltaHistoryArgsSchema>;
