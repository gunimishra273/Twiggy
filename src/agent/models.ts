import { google } from '@ai-sdk/google';
import { groq } from '@ai-sdk/groq';
import type { LanguageModel } from 'ai';

/** Tried in order. A later model is used only if an earlier one fails before doing anything. */
export function genieModels(): LanguageModel[] {
  const models: LanguageModel[] = [];
  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    models.push(
      // Lite first: the larger model allows only about 20 free requests a day.
      google(process.env.GENIE_MODEL || 'gemini-3.5-flash-lite'),
      google(process.env.GENIE_FALLBACK_MODEL || 'gemini-3.1-flash-lite'),
      google('gemini-3.8-flash'),
    );
  }
  if (process.env.GROQ_API_KEY && process.env.GENIE_GROQ_MODEL) models.push(groq(process.env.GENIE_GROQ_MODEL));
  return models;
}
