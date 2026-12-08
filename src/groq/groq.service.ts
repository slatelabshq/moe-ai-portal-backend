import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type IntakeProfile = {
  name?: string;
  phone?: string;
  email?: string;
  service?: string;
  faculty?: string;
  destinations?: string[];
  budgetUsd?: number;
  curriculum?: string[];
  yearGroup?: string;
  sport?: string;
  boarding?: string;
  subject?: string;
  foundationType?: string;
  summerType?: string;
  formType?: string;
  summary?: string;
  application?: Record<string, string>;
};

const INTAKE_KEYS =
  'name, phone, email, service (one of Summer, K–12, Pathways, Sports Pathways, Bachelor\'s, Postgraduate), faculty, destinations (string array of countries), budgetUsd (number, yearly, or null), curriculum (string array), yearGroup, sport, boarding, subject, foundationType, summerType, formType (General, School fair, Sports, Premium agent, or Agent), summary (one sentence), application (object of extra strings: studentEmail, dateOfBirth, nationality, gender, currentClass, parentName, parentSalutation, parentRelationship, parentEmail, parentPhone, courseInterest, intake, additionalInterest, leadStatus, preferredCountry, notes).';

/**
 * Vision model id from Groq docs (Images and Vision, model qwen/qwen3.8-27b).
 * Confirmed on console.groq.com/docs/vision — this is the slug the product asked for.
 */
export const GROQ_VISION_MODEL = 'qwen/qwen3.8-27b';

@Injectable()
export class GroqService {
  private readonly log = new Logger(GroqService.name);
  private readonly apiKey: string | undefined;
  private readonly textModel: string;

  constructor(config: ConfigService) {
    this.apiKey = config.get<string>('GROQ_API_KEY');
    // llama-3.3-70b-versatile is no longer on this Groq account (404).
    // openai/gpt-oss-120b is the listed replacement for removed Llama text models.
    this.textModel = config.get<string>('GROQ_MODEL') ?? 'openai/gpt-oss-120b';
  }

  get configured() {
    return Boolean(this.apiKey);
  }

  /**
   * Turn the counsellor's words into countries, a USD budget, and subject
   * words. Does not see the school list.
   */
  async interpretStudent(input: {
    student: Record<string, unknown>;
    knownCountries: string[];
  }): Promise<string | null> {
    if (!this.apiKey) return null;
    const system = [
      'You interpret one student for a school search. Reply with JSON only:',
      '{"countries":["string"],"facultyTerms":["string"],"budgetUsd":0}',
      'countries: pick from knownCountries. Expand regions. Europe includes UK, Ireland, France, Germany, Netherlands, Spain, Italy, Switzerland, and any other European country in the list. UK includes England, Scotland, Wales, Northern Ireland when those strings exist. Asia, Africa, and North America work the same way. If the destination is already a country, return that country. If destination is empty, return an empty array.',
      'facultyTerms: short words to find in faculty or course names. Medicine or doctor means health, medicine. Computer science means engineering, computing. Business means business, finance, accounting. If faculty and subject are empty, return an empty array.',
      'budgetUsd: the yearly budget in US dollars as a number. Use the given budgetUsd when it is set. Otherwise null.',
    ].join('\n');
    return this.completeRaw(this.textModel, [
      { role: 'system', content: system },
      { role: 'user', content: JSON.stringify(input).slice(0, 12000) },
    ]);
  }

  /**
   * Rank a short list of schools that already passed the code filter.
   */
  async rankSchoolShortlist(input: {
    student: Record<string, unknown>;
    schools: Record<string, unknown>[];
    /** When true, return only the best fits (used on the full list). */
    pickBest?: boolean;
  }): Promise<string | null> {
    if (!this.apiKey) return null;
    const system = [
      'You rank schools that already match this student. Reply with JSON only:',
      '{"schools":[{"id":"string","score":0,"why":["string"]}]}',
      'Use ONLY ids from the list. Return the best 12, highest score first.',
      'score is 0 to 100. why is 2 to 4 short sentences for a family.',
      'Every money amount you write must use displayCurrency only. The budget and each school fee are already in that currency. Do not mention US dollars, or any other currency, unless displayCurrency is USD.',
      'Prefer Active direct partners when the fit is equal. Say when a school is Inactive.',
      'Use consultationNotes when they name a real preference or something to avoid.',
    ].join('\n');
    return this.completeRaw(this.textModel, [
      { role: 'system', content: system },
      {
        role: 'user',
        content: JSON.stringify({
          student: input.student,
          catalogue: input.schools,
        }).slice(0, 110000),
      },
    ]);
  }

  async familySchoolNotes(schools: Record<string, unknown>[]): Promise<string | null> {
    if (!this.apiKey || !schools.length) return null;
    return this.completeRaw(this.textModel, [
      {
        role: 'system',
        content: [
          'Write a short note for a family about each school. Reply with JSON only:',
          '{"blurbs":[{"id":"string","text":"string"}]}',
          'Each text is two sentences. Use only the facts given. Do not invent rankings, scholarships, deadlines, or fees.',
          'Mention the place and one or two real programmes when they are listed.',
          'If a fee is given, you may repeat that figure. Do not convert currency.',
        ].join('\n'),
      },
      { role: 'user', content: JSON.stringify({ schools }).slice(0, 24000) },
    ]);
  }

  /** Facts from a fetched official page only — do not invent. */
  async extractSchoolWebFacts(
    text: string,
    context: { name: string; country: string },
  ): Promise<{
    websiteUrl?: string;
    programmes?: string[];
    teachingLanguages?: string;
    livingCostNote?: string;
    confidence?: string;
  } | null> {
    if (!this.apiKey || !text.trim()) return null;
    const raw = await this.completeRaw(this.textModel, [
      {
        role: 'system',
        content: [
          'Extract school facts from the page text. Reply with JSON only:',
          '{"websiteUrl":null,"programmes":[],"teachingLanguages":null,"livingCostNote":null,"confidence":"low"}',
          'Only include programmes explicitly named on the page (e.g. Medicine, Computer Science, MBA).',
          'If unsure, return an empty programmes array. Do not guess fees or courses.',
          `School context: ${context.name} in ${context.country}.`,
        ].join('\n'),
      },
      { role: 'user', content: text.slice(0, 14000) },
    ]);
    if (!raw) return null;
    try {
      const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/, '').trim();
      return JSON.parse(cleaned) as {
        websiteUrl?: string;
        programmes?: string[];
        teachingLanguages?: string;
        livingCostNote?: string;
        confidence?: string;
      };
    } catch {
      return null;
    }
  }

  async extractIntakeProfile(text: string): Promise<IntakeProfile | null> {
    if (!this.apiKey || !text.trim()) return null;
    return this.complete(
      this.textModel,
      [
        {
          role: 'system',
          content: `Extract a JSON object with keys: ${INTAKE_KEYS} Use only what is explicit. Parent telephone is phone when the student has no number. Map Medicine or medical courses to faculty "Health & Medicine". School-fair or Year 11 / sixth-form profiles are service "K–12" unless the document is clearly an undergraduate application.`,
        },
        { role: 'user', content: text.slice(0, 14000) },
      ],
    );
  }

  /** Image or scanned-page bytes as base64 (no data-URL prefix). */
  async extractIntakeFromImage(
    base64: string,
    mimeType: string,
  ): Promise<IntakeProfile | null> {
    if (!this.apiKey || !base64) return null;
    const mime = mimeType || 'image/jpeg';
    return this.complete(GROQ_VISION_MODEL, [
      {
        role: 'system',
        content: `You read student application photos and scans. Extract a JSON object with keys: ${INTAKE_KEYS} Use only what is visible. Parent telephone is phone when the student has no number. Map Medicine to faculty "Health & Medicine".`,
      },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Extract the student profile fields from this document image.',
          },
          {
            type: 'image_url',
            image_url: { url: `data:${mime};base64,${base64}` },
          },
        ],
      },
    ]);
  }

  private async complete(
    model: string,
    messages: unknown[],
  ): Promise<IntakeProfile | null> {
    const raw = await this.completeRaw(model, messages);
    if (!raw) return null;
    try {
      const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/, '').trim();
      return JSON.parse(cleaned) as IntakeProfile;
    } catch (e) {
      this.log.warn(`Groq JSON: ${e instanceof Error ? e.message : 'parse failed'}`);
      return null;
    }
  }

  private async completeRaw(
    model: string,
    messages: unknown[],
  ): Promise<string | null> {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages,
        }),
      });
      if (!res.ok) {
        this.log.warn(`Groq HTTP ${res.status} model=${model}`);
        return null;
      }
      const json = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      return json.choices?.[0]?.message?.content ?? null;
    } catch (e) {
      this.log.warn(`Groq error: ${e instanceof Error ? e.message : 'request failed'}`);
      return null;
    }
  }
}
