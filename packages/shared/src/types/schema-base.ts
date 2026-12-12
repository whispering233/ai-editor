import { z } from "zod";
import { ENTITY_TYPES } from "../constants/entity.js";

export const entityTypeSchema = z.enum(ENTITY_TYPES);

export const nodeTagsSchema = z.array(z.string().trim().min(1).max(24)).max(5);