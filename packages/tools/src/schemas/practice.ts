import { Type, type Static } from "@earendil-works/pi-ai";
import { MAX_PRACTICE_BRIEF_CHARS, MAX_PRACTICE_TOPIC_CHARS } from "@whispering233/ai-editor-shared";

const textPageFields = {
  offset: Type.Optional(Type.Integer({ minimum: 0 })),
  max_chars: Type.Optional(Type.Integer({ minimum: 1 })),
};

export const practiceTextPageArgsSchema = Type.Object(
  {
    sample_id: Type.String(),
    ...textPageFields,
  },
  { additionalProperties: false },
);

export type PracticeTextPageArgs = Static<typeof practiceTextPageArgsSchema>;

export const freeDraftPageArgsSchema = Type.Object(
  {
    piece_id: Type.String(),
    ...textPageFields,
  },
  { additionalProperties: false },
);

export type FreeDraftPageArgs = Static<typeof freeDraftPageArgsSchema>;

export const styleNotesPageArgsSchema = Type.Object({ ...textPageFields }, { additionalProperties: false });

export type StyleNotesPageArgs = Static<typeof styleNotesPageArgsSchema>;

const feedbackDimensionSchema = Type.Object(
  {
    name: Type.String(),
    sample_trait: Type.String(),
    draft_trait: Type.String(),
    sample_quotes: Type.Optional(Type.Array(Type.String())),
    draft_quotes: Type.Optional(Type.Array(Type.String())),
    advice: Type.String(),
  },
  { additionalProperties: false },
);

export type FeedbackDimensionArgs = Static<typeof feedbackDimensionSchema>;

export const submitStyleFeedbackArgsSchema = Type.Object(
  {
    sample_id: Type.String(),
    dimensions: Type.Array(feedbackDimensionSchema),
    summary: Type.Optional(Type.String()),
  },
  { additionalProperties: false },
);

export type SubmitStyleFeedbackArgs = Static<typeof submitStyleFeedbackArgsSchema>;

export const submitFreeFeedbackArgsSchema = Type.Object(
  {
    piece_id: Type.String(),
    dimensions: Type.Array(feedbackDimensionSchema),
    summary: Type.Optional(Type.String()),
  },
  { additionalProperties: false },
);

export type SubmitFreeFeedbackArgs = Static<typeof submitFreeFeedbackArgsSchema>;

export const submitPracticeTopicArgsSchema = Type.Object(
  {
    piece_id: Type.String(),
    topic: Type.String({ maxLength: MAX_PRACTICE_TOPIC_CHARS }),
    brief: Type.Optional(Type.String({ maxLength: MAX_PRACTICE_BRIEF_CHARS })),
  },
  { additionalProperties: false },
);

export type SubmitPracticeTopicArgs = Static<typeof submitPracticeTopicArgsSchema>;
