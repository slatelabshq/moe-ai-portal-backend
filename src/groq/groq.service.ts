import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type IntakeProfile = {
  service?: string;
  faculty?: string;
  destinations?: string[];
  budgetUsd?: number;
  curriculum?: string[];
  summary?: string;
};

@Injectable()
export class GroqService {
  private readonly log = new Logger(GroqService.name);
  private readonly apiKey: string | undefined;
  private readonly model: string;

  constructor(config: ConfigService) {
    this.apiKey = config.get<string>('GROQ_API_KEY');
    this.model = config.get<string>('GROQ_MODEL') ?? 'llama-3.3-70b-versatile';
  }

  get configured() {
    return Boolean(this.apiKey);
  }

  async extractIntakeProfile(text: string): Promise<IntakeProfile | null> {
    if (!this.apiKey || !text.trim()) return null;
    const body = {
      model: this.model,
      temperature: 0.1,
      response_format: { type: 'json_object' as const },
      messages: [
        {
          role: 'system',
          content:
            'Extract a JSON object with keys: service, faculty, destinations (string array), budgetUsd (number), curriculum (string array), summary (one sentence). Use only what is explicit in the document text.',
        },
        { role: 'user', content: text.slice(0, 12000) },
      ],
    };
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        this.log.warn(`Groq HTTP ${res.status}`);
        return null;
      }
      const json = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const raw = json.choices?.[0]?.message?.content;
      if (!raw) return null;
      return JSON.parse(raw) as IntakeProfile;
    } catch (e) {
      this.log.warn(`Groq error: ${e instanceof Error ? e.message : e}`);
      return null;
    }
  }
}