import OpenAI from 'openai';

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMResponse {
  content: string;
  finishReason: string | null;
}

export class LLMClient {
  private client: OpenAI;
  private model: string;

  constructor(
    baseURL: string = 'http://localhost:1234/v1',
    apiKey: string = 'lm-studio',
    model: string = 'openai/gpt-oss-20b'
  ) {
    this.client = new OpenAI({
      baseURL,
      apiKey,
    });
    this.model = model;
  }

  async chat(messages: LLMMessage[], temperature: number = 0.7, maxTokens: number = 1024): Promise<LLMResponse> {
    try {
      const response = await this.client.chat.completions.create({
        model: this.model,
        messages,
        temperature,
        max_tokens: maxTokens,
      });

      const choice = response.choices[0];
      return {
        content: choice.message?.content || '',
        finishReason: choice.finish_reason,
      };
    } catch (err) {
      console.error('[LLMClient] Error:', err);
      return {
        content: '*static crackles* ...connection lost momentarily...',
        finishReason: 'error',
      };
    }
  }

  async generate(systemPrompt: string, userMessage: string, temperature?: number): Promise<string> {
    const response = await this.chat([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userMessage },
    ], temperature);
    return response.content;
  }
}
