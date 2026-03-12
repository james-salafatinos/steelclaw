import { Component } from '../ecs/Component';

export interface MemoryEntry {
  id: string;
  content: string;
  type: 'episodic' | 'semantic' | 'procedural';
  importance: number;    // 0-1
  timestamp: number;
  tags: string[];
  source?: string;       // who/what created this memory
}

export class Memory extends Component {
  static readonly type = 'memory';

  entries: MemoryEntry[] = [];
  maxEntries: number = 100;
  workingMemory: string[] = []; // current context window

  constructor(maxEntries: number = 100) {
    super();
    this.maxEntries = maxEntries;
  }

  addMemory(entry: Omit<MemoryEntry, 'id' | 'timestamp'>): MemoryEntry {
    const full: MemoryEntry = {
      ...entry,
      id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      timestamp: Date.now(),
    };
    this.entries.push(full);

    // Prune low-importance memories if over limit
    if (this.entries.length > this.maxEntries) {
      this.entries.sort((a, b) => b.importance - a.importance);
      this.entries = this.entries.slice(0, this.maxEntries);
    }

    return full;
  }

  recall(query: string, limit: number = 5): MemoryEntry[] {
    // Simple keyword matching for MVP - upgrade to vector search later
    const queryWords = query.toLowerCase().split(/\s+/);
    const scored = this.entries.map(entry => {
      const text = (entry.content + ' ' + entry.tags.join(' ')).toLowerCase();
      const score = queryWords.reduce((acc, word) => {
        return acc + (text.includes(word) ? 1 : 0);
      }, 0) * entry.importance;
      return { entry, score };
    });

    return scored
      .filter(s => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(s => s.entry);
  }

  getRecent(limit: number = 10): MemoryEntry[] {
    return [...this.entries]
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, limit);
  }

  serialize() {
    return {
      entries: this.entries,
      maxEntries: this.maxEntries,
      workingMemory: this.workingMemory,
    };
  }

  deserialize(data: Record<string, any>) {
    this.entries = data.entries || [];
    this.maxEntries = data.maxEntries || 100;
    this.workingMemory = data.workingMemory || [];
  }
}
