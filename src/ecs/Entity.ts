import { v4 as uuidv4 } from 'uuid';
import { Component } from './Component';

export class Entity {
  readonly id: string;
  private components: Map<string, Component> = new Map();

  constructor(id?: string) {
    this.id = id || uuidv4();
  }

  addComponent<T extends Component>(component: T): this {
    this.components.set(component.type, component);
    return this;
  }

  removeComponent(type: string): this {
    this.components.delete(type);
    return this;
  }

  getComponent<T extends Component>(type: string): T | undefined {
    return this.components.get(type) as T | undefined;
  }

  hasComponent(type: string): boolean {
    return this.components.has(type);
  }

  hasComponents(...types: string[]): boolean {
    return types.every(t => this.components.has(t));
  }

  getAllComponents(): Component[] {
    return Array.from(this.components.values());
  }

  serialize(): Record<string, any> {
    const data: Record<string, any> = { id: this.id, components: {} };
    for (const [type, component] of this.components) {
      data.components[type] = component.serialize();
    }
    return data;
  }
}
