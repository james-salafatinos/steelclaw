import { Component } from '../ecs/Component';

export class Identity extends Component {
  static readonly type = 'identity';

  name: string;
  title: string;
  description: string;
  avatarColor: string; // hex color for 3D representation

  constructor(name: string, title: string, description: string, avatarColor: string = '#00ff88') {
    super();
    this.name = name;
    this.title = title;
    this.description = description;
    this.avatarColor = avatarColor;
  }

  serialize() {
    return {
      name: this.name,
      title: this.title,
      description: this.description,
      avatarColor: this.avatarColor,
    };
  }

  deserialize(data: Record<string, any>) {
    this.name = data.name;
    this.title = data.title;
    this.description = data.description;
    this.avatarColor = data.avatarColor;
  }
}
