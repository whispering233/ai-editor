export interface FocusContext {
  focus_entity_type?: string;
  focus_entity_id?: string;
  focus_node_id?: string;
  focus_deduction?: boolean;
  deduction_prep?: boolean;
  practice_sample_id?: string;
  practice_free_piece_id?: string;
  annotation_review?: { chapter_id: string };
}
