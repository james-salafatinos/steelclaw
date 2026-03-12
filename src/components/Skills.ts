import { Component } from '../ecs/Component';

export interface Skill {
  name: string;
  description: string;
  category: 'communication' | 'analysis' | 'creative' | 'technical' | 'planning';
  proficiency: number; // 0-1
}

export class Skills extends Component {
  static readonly type = 'skills';

  available: Skill[] = [];

  constructor(skills: Skill[] = []) {
    super();
    this.available = skills;
  }

  addSkill(skill: Skill): void {
    const existing = this.available.find(s => s.name === skill.name);
    if (existing) {
      existing.proficiency = Math.min(1, existing.proficiency + 0.1);
    } else {
      this.available.push(skill);
    }
  }

  getBestSkill(category: string): Skill | undefined {
    return this.available
      .filter(s => s.category === category)
      .sort((a, b) => b.proficiency - a.proficiency)[0];
  }

  getSkillList(): string {
    return this.available
      .map(s => `${s.name} (${s.category}, ${Math.round(s.proficiency * 100)}%)`)
      .join(', ');
  }

  serialize() {
    return { available: this.available };
  }

  deserialize(data: Record<string, any>) {
    this.available = data.available || [];
  }
}
