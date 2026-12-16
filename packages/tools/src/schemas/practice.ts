import { Type, type Static } from "typebox";
import { strictObject } from "./helpers.js";
import { MAX_PRACTICE_BRIEF_CHARS, MAX_PRACTICE_TOPIC_CHARS } from "@whispering233/ai-editor-shared";

const textPageFields = {
  offset: Type.Optional(Type.Integer({ minimum: 0 })),
  max_chars: Type.Optional(Type.Integer({ minimum: 1 })),
};

export const practiceTextPageArgsSchema = strictObject({
  sample_id: Type.String(),
  ...textPageFields,
});

export type PracticeTextPageArgs = Static<typeof practiceTextPageArgsSchema>;

export const freeDraftPageArgsSchema = strictObject({
  piece_id: Type.String(),
  ...textPageFields,
});

export type FreeDraftPageArgs = Static<typeof freeDraftPageArgsSchema>;

export const styleNotesPageArgsSchema = strictObject({ ...textPageFields });

export type StyleNotesPageArgs = Static<typeof styleNotesPageArgsSchema>;

const feedbackDimensionSchema = strictObject({
  name: Type.String(),
  sample_trait: Type.String(),
  draft_trait: Type.String(),
  sample_quotes: Type.Optional(Type.Array(Type.String())),
  draft_quotes: Type.Optional(Type.Array(Type.String())),
  advice: Type.String(),
});

export type FeedbackDimensionArgs = Static<typeof feedbackDimensionSchema>;

export const submitStyleFeedbackArgsSchema = strictObject({
  sample_id: Type.String(),
  dimensions: Type.Array(feedbackDimensionSchema),
  summary: Type.Optional(Type.String()),
});

export type SubmitStyleFeedbackArgs = Static<typeof submitStyleFeedbackArgsSchema>;

export const submitFreeFeedbackArgsSchema = strictObject({
  piece_id: Type.String(),
  dimensions: Type.Array(feedbackDimensionSchema),
  summary: Type.Optional(Type.String()),
});

export type SubmitFreeFeedbackArgs = Static<typeof submitFreeFeedbackArgsSchema>;

export const submitPracticeTopicArgsSchema = strictObject({
  piece_id: Type.String(),
  topic: Type.String({ maxLength: MAX_PRACTICE_TOPIC_CHARS }),
  brief: Type.Optional(Type.String({ maxLength: MAX_PRACTICE_BRIEF_CHARS })),
});

export type SubmitPracticeTopicArgs = Static<typeof submitPracticeTopicArgsSchema>;
