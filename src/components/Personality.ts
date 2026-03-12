import { Component } from '../ecs/Component';

export interface PersonalityTraits {
  analytical: number;   // 0-1: how analytical vs intuitive
  creative: number;     // 0-1: how creative vs methodical
  proactive: number;    // 0-1: how proactive vs reactive
  social: number;       // 0-1: how social vs independent
  verbose: number;      // 0-1: how verbose vs terse
  humor: number;        // 0-1: how humorous vs serious
}

export class Personality extends Component {
  static readonly type = 'personality';

  traits: PersonalityTraits;
  tone: string;           // e.g., "dry and witty", "warm and encouraging"
  systemPrompt: string;   // base system prompt for LLM calls
  quirks: string[];       // unique behavioral quirks

  constructor(
    traits: PersonalityTraits,
    tone: string,
    systemPrompt: string,
    quirks: string[] = []
  ) {
    super();
    this.traits = traits;
    this.tone = tone;
    this.systemPrompt = systemPrompt;
    this.quirks = quirks;
  }

  serialize() {
    return {
      traits: this.traits,
      tone: this.tone,
      systemPrompt: this.systemPrompt,
      quirks: this.quirks,
    };
  }

  deserialize(data: Record<string, any>) {
    this.traits = data.traits;
    this.tone = data.tone;
    this.systemPrompt = data.systemPrompt;
    this.quirks = data.quirks || [];
  }
}
