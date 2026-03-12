export abstract class Component {
  static readonly type: string;

  get type(): string {
    return (this.constructor as typeof Component).type;
  }

  abstract serialize(): Record<string, any>;
  abstract deserialize(data: Record<string, any>): void;
}
